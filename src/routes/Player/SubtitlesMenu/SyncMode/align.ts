// Copyright (C) 2017-2026 Smart code 203358507

// Finds the subtitles delay that makes the cues match a reference:
// either the cues of a track that is known to be in sync, or the loudness of the speech.

type Interval = { startTime: number, endTime: number };

type Envelope = {
    // Video time (ms) of the first frame, and the length of one frame (ms).
    start: number,
    step: number,
    values: Float32Array,
};

type Alignment = {
    delay: number,
    // 0..1, how much the best delay stands out from the other candidates.
    confidence: number,
    // How much louder the reference is inside the cues than outside them, at the best delay.
    score: number,
};

const STEP_MS = 20;
const MAX_DELAY_MS = 60 * 1000;
// Other candidates closer than this to the best delay are the same peak.
const PEAK_WIDTH_MS = 1500;

const toEnvelope = (intervals: Interval[], start: number, end: number): Envelope => {
    const values = new Float32Array(Math.max(0, Math.ceil((end - start) / STEP_MS)));
    intervals.forEach(({ startTime, endTime }) => {
        const from = Math.max(0, Math.floor((startTime - start) / STEP_MS));
        const to = Math.min(values.length, Math.ceil((endTime - start) / STEP_MS));
        for (let index = from; index < to; index++) values[index] = 1;
    });
    return { start, step: STEP_MS, values };
};

const resample = (envelope: Envelope): Envelope => {
    if (envelope.step === STEP_MS) return envelope;
    const length = Math.floor((envelope.values.length * envelope.step) / STEP_MS);
    const values = new Float32Array(length);
    for (let index = 0; index < length; index++) {
        values[index] = envelope.values[Math.min(envelope.values.length - 1, Math.floor((index * STEP_MS) / envelope.step))];
    }
    return { start: envelope.start, step: STEP_MS, values };
};

// Scores every delay by how much louder the reference is inside the shifted cues than outside them.
// Delays between `center - maxDelay` and `center + maxDelay` are tried.
const align = (cues: Interval[], reference: Envelope, maxDelay = MAX_DELAY_MS, center = 0): Alignment | null => {
    const { start, values } = resample(reference);
    const length = values.length;
    if (length < 500 || cues.length < 3) return null;

    const total = values.reduce((sum, value) => sum + value, 0);
    const mean = total / length;
    if (mean <= 0 || mean >= 1) return null;

    // prefix[i] = sum of the reference before frame i.
    const prefix = new Float64Array(length + 1);
    for (let index = 0; index < length; index++) prefix[index + 1] = prefix[index] + values[index];

    const base = Math.round(center / STEP_MS) * STEP_MS;
    const steps = Math.floor(maxDelay / STEP_MS);
    const scores = new Float32Array(steps * 2 + 1);
    let best = -1;
    for (let shift = -steps; shift <= steps; shift++) {
        const delay = base + shift * STEP_MS;
        let inside = 0;
        let frames = 0;
        for (const cue of cues) {
            const from = Math.max(0, Math.round((cue.startTime + delay - start) / STEP_MS));
            const to = Math.min(length, Math.round((cue.endTime + delay - start) / STEP_MS));
            if (to > from) {
                inside += prefix[to] - prefix[from];
                frames += to - from;
            }
        }
        // Too few cues land in the analysed window to judge this delay.
        if (frames < length * 0.1 || frames > length * 0.95) {
            scores[shift + steps] = -Infinity;
            continue;
        }
        const outside = (total - inside) / (length - frames);
        scores[shift + steps] = inside / frames - outside;
        if (best === -1 || scores[shift + steps] > scores[best]) best = shift + steps;
    }
    if (best === -1 || !(scores[best] > 0)) return null;

    const peakWidth = Math.round(PEAK_WIDTH_MS / STEP_MS);
    let runnerUp = 0;
    for (let index = 0; index < scores.length; index++) {
        if (Math.abs(index - best) > peakWidth && scores[index] > runnerUp) runnerUp = scores[index];
    }

    return {
        delay: base + (best - steps) * STEP_MS,
        confidence: Math.max(0, Math.min(1, 1 - runnerUp / scores[best])),
        score: scores[best],
    };
};

export type { Alignment, Envelope, Interval };

// Subtitles made for a video that runs at another frame rate play at another speed.
// These are the speeds of the subtitles, relative to the video, that this gives.
const SUBTITLES_RATES = [1, 25 / 23.976, 23.976 / 25, 25 / 24, 24 / 25, 24 / 23.976, 23.976 / 24];

// Cues as they are shown when the subtitles run `rate` times slower than the video.
const scaleCues = (cues: Interval[], rate: number): Interval[] => {
    return rate === 1 ? cues : cues.map(({ startTime, endTime }) => ({ startTime: startTime * rate, endTime: endTime * rate }));
};

// With a rate, a cue at subtitles time `s` is shown at video time `s * rate + offset`.
// The player only knows a delay, so the delay has to change as the video plays:
const delayAt = (offset: number, rate: number, time: number) => (time - offset) * (1 - 1 / rate) + offset;

// The opposite: the offset that gives this delay at this video time.
const offsetFor = (delay: number, rate: number, time: number) => (delay - time * (1 - 1 / rate)) * rate;

export { SUBTITLES_RATES, align, delayAt, offsetFor, scaleCues, toEnvelope };
