// Copyright (C) 2017-2026 Smart code 203358507

// Keeps the subtitles delay right while the video plays: every half a minute it compares
// the cues with the embedded subtitles of the file, or with its speech, and corrects the delay.
// This also follows subtitles that drift away slowly or were cut for another release.

import { useCallback, useEffect, useRef, useState } from 'react';
import { align, toEnvelope } from './SubtitlesMenu/SyncMode/align';
import type { Envelope, Interval } from './SubtitlesMenu/SyncMode/align';
import { fetchReferenceCues, fetchSpeechEnvelope, openMediaSession } from './SubtitlesMenu/SyncMode/media';
import type { MediaSession } from './SubtitlesMenu/SyncMode/media';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const convertStream = require('@stremio/stremio-video/src/withStreamingServer/convertStream');

type AutoSyncState = 'off' | 'analysing' | 'synced' | 'unsure' | 'unavailable';

type AutoSyncMethod = 'subtitles' | 'audio' | null;

type Args = {
    serverURL: string | null,
    stream: unknown | null,
    // The selected subtitles track: another track starts from scratch.
    trackId: string | null,
    cues: Interval[],
    time: number | null,
    delay: number | null,
    // False while there is nothing to sync, or while the user is syncing by hand.
    active: boolean,
    onDelayChanged: (delay: number) => void,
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

const readEnabled = () => {
    try {
        return window.localStorage.getItem(STORAGE_KEY) === '1';
    } catch (_error) {
        return false;
    }
};

const useSubtitlesAutoSync = ({ serverURL, stream, trackId, cues, time, delay, active, onDelayChanged }: Args) => {
    const [enabled, setEnabledState] = useState(readEnabled);
    const [state, setState] = useState<AutoSyncState>('off');
    const [method, setMethod] = useState<AutoSyncMethod>(null);

    const latest = useRef({ cues, time, delay, active, onDelayChanged });
    latest.current = { cues, time, delay, active, onDelayChanged };

    const session = useRef<Promise<MediaSession> | null>(null);
    const run = useRef({ id: 0, busy: false, bucket: -1, trusted: null as number | null, misses: 0, errors: 0, applied: null as number | null, pending: false, bias: 0, manual: null as number | null, anchored: false });
    const [bias, setBias] = useState(0);
    const reset = useCallback(() => {
        run.current = { id: run.current.id + 1, busy: false, bucket: -1, trusted: null, misses: 0, errors: 0, applied: null, pending: false, bias: 0, manual: null, anchored: false };
        setBias(0);
    }, []);

    const setEnabled = useCallback((value: boolean) => {
        setEnabledState(value);
        try {
            window.localStorage.setItem(STORAGE_KEY, value ? '1' : '0');
        } catch (_error) {
            // The choice is only kept for this session.
        }
    }, []);

    const closeSession = useCallback(() => {
        session.current?.then((opened) => opened.close()).catch(() => null);
        session.current = null;
    }, []);

    const getSession = useCallback(() => {
        if (session.current === null) {
            if (serverURL === null || !stream) return Promise.reject(new Error('No streaming server'));
            session.current = (convertStream(serverURL, stream, null, null) as Promise<{ url: string }>)
                .then(({ url }) => openMediaSession(serverURL, url));
            session.current.catch(() => {
                session.current = null;
            });
        }
        return session.current;
    }, [serverURL, stream]);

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

    // A delay that auto sync did not set is a correction by the user: auto sync goes on from it,
    // and keeps the difference between what it found and what the user chose.
    useEffect(() => {
        const current = run.current;
        if (current.pending) {
            if (delay === current.applied) current.pending = false;
            return;
        }
        if (!enabled || delay === null) return;
        if (current.applied === null) {
            current.applied = delay;
        } else if (delay !== current.applied) {
            current.applied = delay;
            current.manual = delay;
            // Look at this part of the video again, around the delay the user chose.
            current.bucket = -1;
        }
    }, [delay, enabled]);

    const second = time === null ? null : Math.floor(time / 1000);
    useEffect(() => {
        const current = run.current;
        const now = latest.current;
        if (!enabled || !now.active || now.time === null || now.delay === null || current.busy || current.errors >= MAX_ERRORS) return;
        const bucket = Math.floor(now.time / BUCKET_MS);
        if (bucket === current.bucket) return;

        const id = current.id;
        current.busy = true;
        const manual = current.manual;
        const wide = manual === null && (current.trusted === null || current.misses >= MAX_MISSES);
        const from = Math.max(0, bucket * BUCKET_MS - (wide ? 45000 : 10000));
        const to = bucket * BUCKET_MS + (wide ? 90000 : 50000);

        (async () => {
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
                setState(run.current.trusted === null ? 'unsure' : 'synced');
                return;
            }

            const { cues: targetCues, delay: currentDelay, onDelayChanged: applyDelay } = latest.current;
            const center = manual !== null ? manual : wide ? (currentDelay ?? 0) - run.current.bias : (run.current.trusted ?? 0);
            // After a correction by the user, never wander far from it.
            const range = !wide ? NARROW_SEARCH_MS : run.current.anchored ? ANCHORED_SEARCH_MS : WIDE_SEARCH_MS;
            const result = align(targetCues, reference, range, center);
            const threshold = (used === 'subtitles' ? 0.2 : 0.3) * (wide ? 1 : 0.5);
            if (manual !== null) {
                // The user's delay stays. What auto sync would have chosen near it tells how far off it is.
                if (run.current.manual === manual) run.current.manual = null;
                run.current.anchored = true;
                run.current.misses = 0;
                if (result !== null && result.confidence >= threshold) {
                    run.current.bias = manual - result.delay;
                    run.current.trusted = result.delay;
                } else {
                    run.current.trusted = manual - run.current.bias;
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
            const next = result.delay + run.current.bias;
            if (currentDelay === null || Math.abs(next - currentDelay) >= MIN_CORRECTION_MS) {
                run.current.applied = next;
                run.current.pending = true;
                applyDelay(next);
            } else {
                run.current.applied = currentDelay;
            }
            setState('synced');
        })().catch((error) => {
            if (run.current.id !== id) return;
            console.warn('Subtitles auto sync failed', error);
            run.current.errors += 1;
            run.current.bucket = bucket;
            closeSession();
            if (run.current.errors >= MAX_ERRORS) setState('unavailable');
        }).finally(() => {
            if (run.current.id === id) run.current.busy = false;
        });
    }, [enabled, active, second, delay, getSession, closeSession]);

    // Speech loudness of a part of the video, for drawing it.
    const loadWaveform = useCallback(async (from: number, to: number) => {
        const opened = await getSession();
        return opened.audio === null ? null : fetchSpeechEnvelope(opened.audio, from, to);
    }, [getSession]);

    return { enabled, state: enabled ? state : 'off' as AutoSyncState, method, bias, setEnabled, loadWaveform };
};

export type { AutoSyncMethod, AutoSyncState };

export default useSubtitlesAutoSync;
