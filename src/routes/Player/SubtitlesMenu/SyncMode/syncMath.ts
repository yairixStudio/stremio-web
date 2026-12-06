// Copyright (C) 2017-2026 Smart code 203358507

type Cue = { startTime: number, endTime: number, text: string };

const LOOP_BEFORE_MS = 6000;
const LOOP_AFTER_MS = 2000;
const NUDGE_MS = 50;
const TAP_ROUND_MS = 10;

// The loop covers what was just heard: mostly before the moment the mode was opened.
const getLoopWindow = (time: number) => {
    const start = Math.max(0, time - LOOP_BEFORE_MS);
    return { start, end: start + LOOP_BEFORE_MS + LOOP_AFTER_MS };
};

// Index of the cue shown closest to the given video time, or -1.
const findNearestCue = (cues: Cue[], delay: number, time: number) => {
    let nearest = -1;
    let distance = Infinity;
    cues.forEach((cue, index) => {
        const start = cue.startTime + delay;
        const end = cue.endTime + delay;
        const cueDistance = time < start ? start - time : time > end ? time - end : 0;
        if (cueDistance < distance) {
            distance = cueDistance;
            nearest = index;
        }
    });
    return nearest;
};

// Delay that makes the cue start exactly at the given video time.
const delayForCueAt = (cue: Cue, time: number) => {
    return Math.round((time - cue.startTime) / TAP_ROUND_MS) * TAP_ROUND_MS;
};

// Delay that puts `next` where `current` is shown now.
const delayForCueSwap = (current: Cue, next: Cue, delay: number) => {
    return delay + current.startTime - next.startTime;
};

const formatSyncDelay = (delay: number) => {
    const sign = delay > 0 ? '+' : delay < 0 ? '-' : '';
    return `${sign}${(Math.abs(delay) / 1000).toFixed(2)}s`;
};

export type { Cue };

export {
    LOOP_AFTER_MS,
    LOOP_BEFORE_MS,
    NUDGE_MS,
    delayForCueAt,
    delayForCueSwap,
    findNearestCue,
    formatSyncDelay,
    getLoopWindow,
};
