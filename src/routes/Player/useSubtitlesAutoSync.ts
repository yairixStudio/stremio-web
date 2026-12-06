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

const useSubtitlesAutoSync = ({ serverURL, stream, cues, time, delay, active, onDelayChanged }: Args) => {
    const [enabled, setEnabledState] = useState(readEnabled);
    const [state, setState] = useState<AutoSyncState>('off');
    const [method, setMethod] = useState<AutoSyncMethod>(null);

    const latest = useRef({ cues, time, delay, active, onDelayChanged });
    latest.current = { cues, time, delay, active, onDelayChanged };

    const session = useRef<Promise<MediaSession> | null>(null);
    const run = useRef({ id: 0, busy: false, bucket: -1, trusted: null as number | null, misses: 0, errors: 0, applied: null as number | null, pending: false });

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
        run.current = { id: run.current.id + 1, busy: false, bucket: -1, trusted: null, misses: 0, errors: 0, applied: null, pending: false };
        setMethod(null);
        return closeSession;
    }, [serverURL, stream, closeSession]);

    useEffect(() => {
        if (!enabled) {
            run.current = { ...run.current, id: run.current.id + 1, busy: false, bucket: -1, trusted: null, misses: 0, errors: 0, applied: null, pending: false };
            setState('off');
        } else {
            setState((current) => current === 'off' ? 'analysing' : current);
        }
    }, [enabled]);

    // A delay that auto sync did not set means the user took over.
    useEffect(() => {
        const current = run.current;
        if (current.pending) {
            if (delay === current.applied) current.pending = false;
            return;
        }
        if (enabled && current.applied !== null && delay !== null && delay !== current.applied) {
            setEnabled(false);
        }
    }, [delay, enabled, setEnabled]);

    const second = time === null ? null : Math.floor(time / 1000);
    useEffect(() => {
        const current = run.current;
        const now = latest.current;
        if (!enabled || !now.active || now.time === null || now.delay === null || current.busy || current.errors >= MAX_ERRORS) return;
        const bucket = Math.floor(now.time / BUCKET_MS);
        if (bucket === current.bucket) return;

        const id = current.id;
        current.busy = true;
        const wide = current.trusted === null || current.misses >= MAX_MISSES;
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
            const center = wide ? (currentDelay ?? 0) : (run.current.trusted ?? 0);
            const result = align(targetCues, reference, wide ? WIDE_SEARCH_MS : NARROW_SEARCH_MS, center);
            const threshold = (used === 'subtitles' ? 0.2 : 0.3) * (wide ? 1 : 0.5);
            if (result === null || result.confidence < threshold) {
                run.current.misses += 1;
                setState('unsure');
                return;
            }
            run.current.misses = 0;
            run.current.trusted = result.delay;
            if (currentDelay === null || Math.abs(result.delay - currentDelay) >= MIN_CORRECTION_MS) {
                run.current.applied = result.delay;
                run.current.pending = true;
                applyDelay(result.delay);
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
    }, [enabled, active, second, getSession, closeSession]);

    // Speech loudness of a part of the video, for drawing it.
    const loadWaveform = useCallback(async (from: number, to: number) => {
        const opened = await getSession();
        return opened.audio === null ? null : fetchSpeechEnvelope(opened.audio, from, to);
    }, [getSession]);

    return { enabled, state: enabled ? state : 'off' as AutoSyncState, method, setEnabled, loadWaveform };
};

export type { AutoSyncMethod, AutoSyncState };

export default useSubtitlesAutoSync;
