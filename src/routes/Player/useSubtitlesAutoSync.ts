// Copyright (C) 2017-2026 Smart code 203358507

// Keeps the subtitles delay right while the video plays: every half a minute it compares
// the cues with the embedded subtitles of the file, or with its speech, and corrects the delay.
// This also follows subtitles that drift away slowly or were cut for another release.

import { useCallback, useEffect, useRef, useState } from 'react';
import { SUBTITLES_RATES, align, delayAt, offsetFor, scaleCues, toEnvelope } from './SubtitlesMenu/SyncMode/align';
import type { Alignment } from './SubtitlesMenu/SyncMode/align';
import type { Envelope, Interval } from './SubtitlesMenu/SyncMode/align';
import { fetchAudioClip, fetchReferenceCues, fetchSpeechEnvelope, openMediaSession } from './SubtitlesMenu/SyncMode/media';
import journal, { packUnit } from './syncJournal';
import type { MediaSession } from './SubtitlesMenu/SyncMode/media';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const convertStream = require('@stremio/stremio-video/src/withStreamingServer/convertStream');

type AutoSyncState = 'off' | 'analysing' | 'synced' | 'unsure' | 'unavailable';

type AutoSyncMethod = 'subtitles' | 'audio' | null;

type Args = {
    serverURL: string | null,
    stream: unknown | null,
    // False where reading the media would take the server's only transcoder away from the player.
    supported: boolean,
    // For the sync journal.
    title: string | null,
    trackLabel: string | null,
    // The selected subtitles track: another track starts from scratch.
    trackId: string | null,
    cues: Interval[],
    time: number | null,
    delay: number | null,
    // False while there is nothing to sync, or while the user is syncing by hand.
    active: boolean,
    onDelayChanged: (delay: number) => void,
    // Sets the delay without saving it: used for the small steps that follow another speed.
    onDelayAdjusted: (delay: number) => void,
};

const STORAGE_KEY = 'subtitlesAutoSync';
const BUCKET_MS = 30 * 1000;
const WIDE_SEARCH_MS = 60 * 1000;
const NARROW_SEARCH_MS = 3 * 1000;
const ANCHORED_SEARCH_MS = 10 * 1000;
// Smaller corrections are not visible, and would only make the delay jitter.
const MIN_CORRECTION_MS = 40;
const MAX_MISSES = 3;
const MAX_ERRORS = 3;
const SEEK_JUMP_MS = 3 * 1000;
const AFTER_SEEK_WAIT_MS = 4 * 1000;
// Another speed is only believed when it fits clearly better than the same speed.
const RATE_ADVANTAGE = 1.15;
// Corrections by the user that follow each other within this time are one correction: the last one counts.
const CORRECTION_SETTLE_MS = 8 * 1000;
const EVIDENCE_AROUND_MS = 60 * 1000;
const CLIP_AROUND_MS = 10 * 1000;

// What is playing, without the addresses and keys a stream URL may carry.
const describeStream = (stream: unknown) => {
    const { url, infoHash, fileIdx } = (stream ?? {}) as { url?: string, infoHash?: string, fileIdx?: number };
    let file: string | null = null;
    try {
        file = typeof url === 'string' ? decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '') : null;
    } catch (_error) {
        file = null;
    }
    return { infoHash: infoHash ?? null, fileIdx: fileIdx ?? null, file };
};

const readEnabled = () => {
    try {
        return window.localStorage.getItem(STORAGE_KEY) === '1';
    } catch (_error) {
        return false;
    }
};

const useSubtitlesAutoSync = ({ serverURL, stream, supported, title, trackLabel, trackId, cues, time, delay, active, onDelayChanged, onDelayAdjusted }: Args) => {
    const [enabled, setEnabledState] = useState(readEnabled);
    const [state, setState] = useState<AutoSyncState>('off');
    const [method, setMethod] = useState<AutoSyncMethod>(null);

    const latest = useRef({ cues, time, delay, active, enabled, onDelayChanged, onDelayAdjusted });
    latest.current = { cues, time, delay, active, enabled, onDelayChanged, onDelayAdjusted };

    const session = useRef<Promise<MediaSession> | null>(null);
    const run = useRef({ id: 0, busy: false, bucket: -1, trusted: null as number | null, misses: 0, errors: 0, applied: null as number | null, pending: false, bias: 0, manual: null as number | null, anchored: false, rate: 1 });
    const [rate, setRate] = useState(1);
    const [bias, setBias] = useState(0);
    const reset = useCallback(() => {
        run.current = { id: run.current.id + 1, busy: false, bucket: -1, trusted: null, misses: 0, errors: 0, applied: null, pending: false, bias: 0, manual: null, anchored: false, rate: 1 };
        setBias(0);
        setRate(1);
    }, []);

    const setEnabled = useCallback((value: boolean) => {
        setEnabledState(value);
        try {
            window.localStorage.setItem(STORAGE_KEY, value ? '1' : '0');
        } catch (_error) {
            // The choice is only kept for this session.
        }
    }, []);

    // The server reads a media track in order, so only one reader at a time.
    const lock = useRef<Promise<unknown>>(Promise.resolve());
    const exclusive = useCallback(<T>(task: () => Promise<T>): Promise<T> => {
        const result = lock.current.then(task, task);
        lock.current = result.catch(() => null);
        return result;
    }, []);

    const closeSession = useCallback(() => {
        session.current?.then((opened) => opened.close()).catch(() => null);
        session.current = null;
    }, []);

    const getSession = useCallback(() => {
        if (session.current === null) {
            if (!supported || serverURL === null || !stream) return Promise.reject(new Error('No streaming server'));
            session.current = (convertStream(serverURL, stream, null, null) as Promise<{ url: string }>)
                .then(({ url }) => openMediaSession(serverURL, url));
            session.current.catch(() => {
                session.current = null;
            });
        }
        return session.current;
    }, [serverURL, stream, supported]);

    // A new video starts from scratch.
    useEffect(() => {
        reset();
        setMethod(null);
        return closeSession;
    }, [serverURL, stream, closeSession, reset]);

    useEffect(() => {
        reset();
    }, [trackId, reset]);

    useEffect(() => {
        if (!enabled) {
            reset();
            setState('off');
        } else {
            setState((current) => current === 'off' ? 'analysing' : current);
        }
    }, [enabled, reset]);

    // The material around a correction by the user, for studying later why it was needed.
    const collectEvidence = useCallback((correction: { time: number, before: number, after: number, attempts: object[] }) => {
        const from = Math.max(0, correction.time - EVIDENCE_AROUND_MS);
        const to = correction.time + EVIDENCE_AROUND_MS;
        const targetCues = latest.current.cues
            .filter((cue) => cue.endTime + correction.after > from && cue.startTime + correction.after < to)
            .map((cue) => ({ s: cue.startTime, e: cue.endTime, t: (cue as { text?: string }).text ?? '' }));
        exclusive(async () => {
            const evidence: Record<string, unknown> = { ...correction, from, to, cues: targetCues };
            const opened = await getSession();
            if (opened.subtitles !== null) {
                evidence.reference = (await fetchReferenceCues(opened.subtitles, from, to)).map((cue) => [cue.startTime, cue.endTime]);
            }
            if (opened.audio !== null) {
                const envelope = await fetchSpeechEnvelope(opened.audio, from, to);
                if (envelope !== null) evidence.envelope = { start: envelope.start, step: envelope.step, values: packUnit(envelope.values) };
                const clip = await fetchAudioClip(opened.audio, Math.max(0, correction.time - CLIP_AROUND_MS), correction.time + CLIP_AROUND_MS);
                if (clip !== null) {
                    const file = `clip-${Math.round(correction.time / 1000)}s-${Date.now()}.mp4`;
                    journal.audio(file, clip.bytes);
                    evidence.audio = { file, start: clip.start, end: clip.end };
                }
            }
            return evidence;
        }).then((evidence) => journal.event('correction', evidence))
            .catch((error) => journal.event('correction', { ...correction, cues: targetCues, evidenceError: String(error) }));
    }, [exclusive, getSession]);

    // A delay that auto sync did not set is a correction by the user: auto sync goes on from it,
    // and keeps the difference between what it found and what the user chose.
    const lastDelay = useRef<number | null>(null);
    const burst = useRef<{ before: number, attempts: object[], timer: ReturnType<typeof setTimeout> } | null>(null);
    useEffect(() => {
        const current = run.current;
        const previous = lastDelay.current;
        lastDelay.current = delay;
        if (current.pending) {
            if (delay === current.applied) current.pending = false;
            return;
        }
        if (delay === null) return;
        if (enabled && current.applied === null) current.applied = delay;
        if (previous === null || delay === previous || !latest.current.active) return;

        const now = latest.current.time ?? 0;
        journal.event('manual', { time: now, from: previous, to: delay, auto: enabled });
        // Several tries in a row are one correction, and its last value is the one that counts.
        if (burst.current !== null) clearTimeout(burst.current.timer);
        const before = burst.current?.before ?? previous;
        const attempts = [...(burst.current?.attempts ?? []), { time: now, delay }];
        burst.current = {
            before,
            attempts,
            timer: setTimeout(() => {
                burst.current = null;
                collectEvidence({ time: now, before, after: delay, attempts });
            }, CORRECTION_SETTLE_MS),
        };

        if (enabled) {
            current.applied = delay;
            current.manual = delay;
            // Look at this part of the video again, around the delay the user chose.
            current.bucket = -1;
        }
    }, [delay, enabled, collectEvidence]);

    useEffect(() => {
        if (stream) journal.begin(title, { stream: describeStream(stream) });
        return () => {
            if (burst.current !== null) clearTimeout(burst.current.timer);
            burst.current = null;
        };
    }, [stream]);

    useEffect(() => {
        lastDelay.current = null;
        if (trackId !== null) journal.event('track', { time: latest.current.time, trackId, label: trackLabel, delay: latest.current.delay });
    }, [trackId]);

    useEffect(() => {
        journal.event('auto', { time: latest.current.time, enabled, delay: latest.current.delay });
    }, [enabled]);

    const second = time === null ? null : Math.floor(time / 1000);

    // Right after a jump the player itself needs the server, so let it go first.
    const jump = useRef({ time: time ?? 0, at: 0 });
    if (time !== null) {
        if (Math.abs(time - jump.current.time) > SEEK_JUMP_MS) jump.current.at = Date.now();
        jump.current.time = time;
    }

    useEffect(() => {
        const current = run.current;
        const now = latest.current;
        if (Date.now() - jump.current.at < AFTER_SEEK_WAIT_MS) return;
        if (enabled && !supported) {
            setState('unavailable');
            return;
        }
        if (!enabled || !now.active || now.time === null || now.delay === null || current.busy || current.errors >= MAX_ERRORS) return;
        const bucket = Math.floor(now.time / BUCKET_MS);
        if (bucket === current.bucket) return;

        const id = current.id;
        current.busy = true;
        const manual = current.manual;
        const wide = manual === null && (current.trusted === null || current.misses >= MAX_MISSES);
        const from = Math.max(0, bucket * BUCKET_MS - (wide ? 45000 : 10000));
        const to = bucket * BUCKET_MS + (wide ? 90000 : 50000);

        exclusive(async () => {
            const opened = await getSession();
            let reference: Envelope | null = null;
            let used: AutoSyncMethod = null;
            if (opened.subtitles !== null) {
                const referenceCues = await fetchReferenceCues(opened.subtitles, from, to);
                used = 'subtitles';
                // A quiet scene: nothing to compare, keep the delay as it is.
                if (referenceCues.length >= 3) reference = toEnvelope(referenceCues, from, to);
            } else if (opened.audio !== null) {
                used = 'audio';
                reference = await fetchSpeechEnvelope(opened.audio, from, to);
            }
            if (run.current.id !== id) return;
            run.current.errors = 0;
            run.current.bucket = bucket;
            if (manual === null && run.current.manual !== null) {
                // The user corrected the delay meanwhile: start over from their delay.
                run.current.bucket = -1;
                return;
            }
            if (used === null) {
                run.current.errors = MAX_ERRORS;
                setState('unavailable');
                return;
            }
            setMethod(used);
            if (reference === null) {
                journal.event('analysis', { time: latest.current.time, from, to, method: used, wide, manual, found: null, reason: 'nothing to compare' });
                setState(run.current.trusted === null ? 'unsure' : 'synced');
                return;
            }

            const { cues: targetCues, delay: currentDelay, time: currentTime, onDelayChanged: applyDelay } = latest.current;
            const now = currentTime ?? bucket * BUCKET_MS;
            // After a correction by the user, never wander far from it.
            const range = !wide ? NARROW_SEARCH_MS : run.current.anchored ? ANCHORED_SEARCH_MS : WIDE_SEARCH_MS;
            const threshold = (used === 'subtitles' ? 0.2 : 0.3) * (wide ? 1 : 0.5);
            const tryRate = (candidate: number) => {
                const startFrom = manual !== null ? manual : wide ? (currentDelay ?? 0) - run.current.bias : null;
                const center = startFrom !== null ? offsetFor(startFrom, candidate, now) : (run.current.trusted ?? 0);
                return align(scaleCues(targetCues, candidate), reference, range, center);
            };
            let usedRate = run.current.rate;
            let result: Alignment | null = tryRate(usedRate);
            if (wide) {
                // The first look, or a lost track: also check whether the subtitles run at another speed.
                const sameSpeed = tryRate(1);
                usedRate = 1;
                result = sameSpeed;
                SUBTITLES_RATES.slice(1).forEach((candidate) => {
                    const other = tryRate(candidate);
                    if (other !== null && other.confidence >= threshold && other.score > (result?.score ?? 0) * (usedRate === 1 ? RATE_ADVANTAGE : 1)) {
                        usedRate = candidate;
                        result = other;
                    }
                });
            }
            journal.event('analysis', {
                time: now, from, to, method: used, wide, manual, range, rate: usedRate,
                found: result?.delay ?? null, confidence: result?.confidence ?? null, score: result?.score ?? null, threshold,
                delayBefore: currentDelay, bias: run.current.bias, trusted: run.current.trusted,
            });
            if (manual !== null) {
                // The user's delay stays. What auto sync would have chosen near it tells how far off it is.
                if (run.current.manual === manual) run.current.manual = null;
                run.current.anchored = true;
                run.current.misses = 0;
                if (result !== null && result.confidence >= threshold) {
                    run.current.bias = manual - delayAt(result.delay, usedRate, now);
                    run.current.trusted = result.delay;
                } else {
                    run.current.trusted = offsetFor(manual - run.current.bias, usedRate, now);
                }
                setBias(run.current.bias);
                setState('synced');
                return;
            }
            if (result === null || result.confidence < threshold) {
                run.current.misses += 1;
                setState('unsure');
                return;
            }
            run.current.misses = 0;
            run.current.trusted = result.delay;
            run.current.rate = usedRate;
            setRate(usedRate);
            const next = Math.round(delayAt(result.delay, usedRate, latest.current.time ?? now) + run.current.bias);
            if (currentDelay === null || Math.abs(next - currentDelay) >= MIN_CORRECTION_MS) {
                run.current.applied = next;
                run.current.pending = true;
                applyDelay(next);
            } else {
                run.current.applied = currentDelay;
            }
            setState('synced');
        }).catch((error) => {
            if (run.current.id !== id) return;
            console.warn('Subtitles auto sync failed', error);
            journal.event('error', { time: latest.current.time, message: String(error) });
            run.current.errors += 1;
            run.current.bucket = bucket;
            closeSession();
            if (run.current.errors >= MAX_ERRORS) setState('unavailable');
        }).finally(() => {
            if (run.current.id === id) run.current.busy = false;
        });
    }, [enabled, active, second, delay, getSession, closeSession]);

    // Subtitles at another speed need a slightly different delay every second.
    useEffect(() => {
        const current = run.current;
        const now = latest.current;
        if (!enabled || !now.active || now.time === null || now.delay === null) return;
        if (current.rate === 1 || current.trusted === null || current.pending || current.manual !== null || burst.current !== null) return;
        const next = Math.round(delayAt(current.trusted, current.rate, now.time) + current.bias);
        if (Math.abs(next - now.delay) < MIN_CORRECTION_MS) return;
        current.applied = next;
        current.pending = true;
        now.onDelayAdjusted(next);
    }, [enabled, active, second]);

    // Speech loudness of a part of the video, for drawing it.
    const loadWaveform = useCallback((from: number, to: number) => exclusive(async () => {
        const opened = await getSession();
        return opened.audio === null ? null : fetchSpeechEnvelope(opened.audio, from, to);
    }), [getSession, exclusive]);

    return { enabled, state: enabled ? state : 'off' as AutoSyncState, method, bias, rate, setEnabled, loadWaveform };
};

export type { AutoSyncMethod, AutoSyncState };

export default useSubtitlesAutoSync;
