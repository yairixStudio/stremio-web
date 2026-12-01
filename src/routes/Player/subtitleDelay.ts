// Copyright (C) 2017-2026 Smart code 203358507

const SUBTITLES_DELAY_STEP_MS = 100;
const SUBTITLES_DELAY_REPEAT_DELAY_MS = 250;
const SUBTITLES_DELAY_REPEAT_INTERVAL_MS = 100;
const INITIAL_STEP_MULTIPLIER = 3;
const MAX_STEP_MULTIPLIER = 6;

const snapSubtitleDelay = (delay: number, direction: number) => {
    const snap = direction > 0 ? Math.floor : Math.ceil;
    return snap(delay / SUBTITLES_DELAY_STEP_MS) * SUBTITLES_DELAY_STEP_MS;
};

const getSubtitleDelayStepMultiplier = (heldForMs: number) => {
    return Math.min(Math.floor(heldForMs / 1000) + INITIAL_STEP_MULTIPLIER, MAX_STEP_MULTIPLIER);
};

// The delay slider uses a non-linear scale: precise around zero, and covering
// more time per pixel towards both ends, so large offsets stay reachable.
const SUBTITLES_DELAY_SLIDER_MAX_MS = 5 * 60 * 1000;
const SUBTITLES_DELAY_SLIDER_CURVE = 3;
// Each dash on the delay track represents this much time.
const SUBTITLES_DELAY_SLIDER_SEGMENT_MS = 10 * 1000;
// Dashes shorter than this (in half-track units) are merged into the next one.
const SUBTITLES_DELAY_SLIDER_MIN_SEGMENT = 0.06;

const clampUnit = (value: number) => Math.min(1, Math.max(0, value));

// Delay (ms) -> slider position in [0, 1], with 0.5 meaning no delay.
const subtitleDelayToPosition = (delay: number) => {
    const magnitude = Math.min(Math.abs(delay) / SUBTITLES_DELAY_SLIDER_MAX_MS, 1);
    const offset = Math.sign(delay) * Math.pow(magnitude, 1 / SUBTITLES_DELAY_SLIDER_CURVE);
    return clampUnit((offset + 1) / 2);
};

const getSubtitleDelaySnap = (delay: number) => {
    const magnitude = Math.abs(delay);
    if (magnitude < 10 * 1000) return SUBTITLES_DELAY_STEP_MS;
    if (magnitude < 60 * 1000) return 500;
    return 1000;
};

// Slider position in [0, 1] -> delay (ms), rounded to a step that grows with the delay.
const positionToSubtitleDelay = (position: number) => {
    const offset = clampUnit(position) * 2 - 1;
    const delay = Math.sign(offset) * SUBTITLES_DELAY_SLIDER_MAX_MS * Math.pow(Math.abs(offset), SUBTITLES_DELAY_SLIDER_CURVE);
    const snap = getSubtitleDelaySnap(delay);
    return Math.round(delay / snap) * snap;
};

type SliderSegment = { start: number, end: number };

// Dashes of the delay track, as [start, end] slider positions.
const getSubtitleDelaySegments = (): SliderSegment[] => {
    const segments: SliderSegment[] = [];
    const steps = Math.max(1, Math.round(SUBTITLES_DELAY_SLIDER_MAX_MS / SUBTITLES_DELAY_SLIDER_SEGMENT_MS));
    let previous = 0;
    for (let step = 1; step <= steps; step++) {
        const offset = 2 * subtitleDelayToPosition(Math.min(SUBTITLES_DELAY_SLIDER_MAX_MS, step * SUBTITLES_DELAY_SLIDER_SEGMENT_MS)) - 1;
        if (offset - previous >= SUBTITLES_DELAY_SLIDER_MIN_SEGMENT || step === steps) {
            segments.push({ start: (previous + 1) / 2, end: (offset + 1) / 2 });
            segments.push({ start: (1 - offset) / 2, end: (1 - previous) / 2 });
            previous = offset;
        }
    }
    return segments.sort((a, b) => a.start - b.start);
};

export type { SliderSegment };

export {
    getSubtitleDelaySegments,
    getSubtitleDelayStepMultiplier,
    positionToSubtitleDelay,
    subtitleDelayToPosition,
    SUBTITLES_DELAY_SLIDER_MAX_MS,
    SUBTITLES_DELAY_STEP_MS,
    SUBTITLES_DELAY_REPEAT_DELAY_MS,
    SUBTITLES_DELAY_REPEAT_INTERVAL_MS,
    snapSubtitleDelay,
};
