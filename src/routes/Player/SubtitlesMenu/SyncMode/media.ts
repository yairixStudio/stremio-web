// Copyright (C) 2017-2026 Smart code 203358507

// Reads the in-sync material of the playing file from the streaming server:
// the cues of an embedded subtitles track, and the loudness of the audio.

import type { Envelope, Interval } from './align';

type Segment = { url: string, start: number, end: number };

type Playlist = { init: string | null, segments: Segment[] };

type MediaSession = {
    audio: string | null,
    subtitles: string | null,
    close: () => void,
};

const ENVELOPE_STEP_MS = 20;
const AAC_SAMPLE_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

const fetchText = async (url: string, signal?: AbortSignal) => {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`${response.status} for ${url}`);
    return response.text();
};

const fetchBytes = async (url: string, signal?: AbortSignal) => {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`${response.status} for ${url}`);
    return new Uint8Array(await response.arrayBuffer());
};

const retry = <T>(request: () => Promise<T>) => request().catch(() => request());

const attribute = (line: string, name: string) => {
    const match = new RegExp(`${name}=("([^"]*)"|[^,]*)`).exec(line);
    return match ? (match[2] ?? match[1]) : null;
};

// Opens a transcoding session for the media, only to read its audio and subtitles tracks.
const openMediaSession = async (serverURL: string, mediaURL: string, signal?: AbortSignal): Promise<MediaSession> => {
    const id = `subsync${Math.random().toString(36).slice(2, 10)}`;
    const base = new URL(`/hlsv2/${id}/`, serverURL);
    const master = new URL('master.m3u8', base);
    master.searchParams.set('mediaURL', mediaURL);
    const lines = (await fetchText(master.toString(), signal)).split('\n').filter((line) => line.startsWith('#EXT-X-MEDIA:'));

    const uri = (line: string | undefined) => {
        const value = line ? attribute(line, 'URI') : null;
        return value ? new URL(value, master).toString() : null;
    };
    const subtitles = lines.filter((line) => attribute(line, 'TYPE') === 'SUBTITLES');

    return {
        audio: uri(lines.find((line) => attribute(line, 'TYPE') === 'AUDIO' && attribute(line, 'URI'))),
        // A forced track only covers a few foreign lines, so it is a poor reference.
        subtitles: uri(subtitles.find((line) => attribute(line, 'FORCED') !== 'YES') ?? subtitles[0]),
        close: () => {
            fetch(new URL('destroy', base).toString()).catch(() => null);
        },
    };
};

const fetchPlaylist = async (url: string, signal?: AbortSignal): Promise<Playlist> => {
    const playlist: Playlist = { init: null, segments: [] };
    let time = 0;
    let duration = 0;
    (await fetchText(url, signal)).split('\n').forEach((line) => {
        if (line.startsWith('#EXT-X-MAP:')) {
            const init = attribute(line, 'URI');
            playlist.init = init ? new URL(init, url).toString() : null;
        } else if (line.startsWith('#EXTINF:')) {
            duration = parseFloat(line.slice('#EXTINF:'.length)) * 1000;
        } else if (line.trim().length > 0 && !line.startsWith('#')) {
            playlist.segments.push({ url: new URL(line.trim(), url).toString(), start: time, end: time + duration });
            time += duration;
        }
    });
    return playlist;
};

const inRange = (playlist: Playlist, from: number, to: number) => {
    return playlist.segments.filter((segment) => segment.end > from && segment.start < to);
};

const parseVTTTime = (value: string) => {
    const parts = value.trim().split(':').map(parseFloat);
    return parts.reduce((total, part) => total * 60 + part, 0) * 1000;
};

// Cues of the embedded subtitles track between two video times (ms).
const fetchReferenceCues = async (playlistURL: string, from: number, to: number, signal?: AbortSignal): Promise<Interval[]> => {
    const playlist = await fetchPlaylist(playlistURL, signal);
    // Segments do not line up with their cues exactly, so read one more on each side.
    const segments = inRange(playlist, from - 15000, to + 15000);
    // One at a time: the server reads a track in order, and fails requests that jump around.
    const texts: string[] = [];
    for (const segment of segments) {
        texts.push(await retry(() => fetchText(segment.url, signal)).catch(() => ''));
    }
    const cues = new Map<number, Interval>();
    texts.forEach((text) => text.split('\n').forEach((line) => {
        const match = /^([\d:.]+)\s+-->\s+([\d:.]+)/.exec(line);
        if (!match) return;
        const startTime = parseVTTTime(match[1]);
        const endTime = parseVTTTime(match[2]);
        if (endTime > from && startTime < to) cues.set(startTime, { startTime, endTime });
    }));
    return Array.from(cues.values()).sort((a, b) => a.startTime - b.startTime);
};

type Box = { type: string, start: number, end: number };

const boxes = (data: Uint8Array, start: number, end: number): Box[] => {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const list: Box[] = [];
    let offset = start;
    while (offset + 8 <= end) {
        const size = view.getUint32(offset);
        const type = String.fromCharCode(data[offset + 4], data[offset + 5], data[offset + 6], data[offset + 7]);
        if (size < 8 || offset + size > end) break;
        list.push({ type, start: offset + 8, end: offset + size });
        offset += size;
    }
    return list;
};

const findBox = (data: Uint8Array, path: string[], start = 0, end = data.length): Box | null => {
    const box = boxes(data, start, end).find(({ type }) => type === path[0]);
    if (!box) return null;
    return path.length === 1 ? box : findBox(data, path.slice(1), box.start, box.end);
};

// AAC settings (object type, sample rate index, channels) from the init segment.
const readAACConfig = (init: Uint8Array) => {
    const stsd = findBox(init, ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stsd']);
    if (!stsd) return null;
    // Skip the stsd header (8) and the mp4a sample entry header (8 + 28) to reach its child boxes.
    const esds = boxes(init, stsd.start + 8 + 8 + 28, stsd.end).find(({ type }) => type === 'esds');
    if (!esds) return null;
    for (let offset = esds.start + 4; offset < esds.end - 2; offset++) {
        // DecoderSpecificInfo descriptor, with a 1 to 4 bytes long size.
        if (init[offset] !== 0x05) continue;
        let position = offset + 1;
        while (init[position] & 0x80) position++;
        position++;
        const objectType = init[position] >> 3;
        const rateIndex = ((init[position] & 0x07) << 1) | (init[position + 1] >> 7);
        const channels = (init[position + 1] >> 3) & 0x0f;
        if (objectType > 0 && objectType <= 4 && rateIndex < AAC_SAMPLE_RATES.length && channels > 0) {
            return { objectType, rateIndex, channels };
        }
    }
    return null;
};

// Rewrites a fragmented MP4 audio segment as an ADTS stream, which every browser can decode.
const toADTS = (init: Uint8Array, segment: Uint8Array) => {
    const config = readAACConfig(init);
    if (!config) return null;
    const view = new DataView(segment.buffer, segment.byteOffset, segment.byteLength);
    const frames: Uint8Array[] = [];
    const top = boxes(segment, 0, segment.length);
    top.forEach((moof, index) => {
        if (moof.type !== 'moof') return;
        const mdat = top.slice(index + 1).find(({ type }) => type === 'mdat');
        const traf = findBox(segment, ['traf'], moof.start, moof.end);
        if (!mdat || !traf) return;
        const children = boxes(segment, traf.start, traf.end);
        const tfhd = children.find(({ type }) => type === 'tfhd');
        let defaultSize = 0;
        if (tfhd) {
            const flags = view.getUint32(tfhd.start) & 0xffffff;
            let offset = tfhd.start + 8;
            if (flags & 0x01) offset += 8;
            if (flags & 0x02) offset += 4;
            if (flags & 0x08) offset += 4;
            if (flags & 0x10) defaultSize = view.getUint32(offset);
        }
        let position = mdat.start;
        children.filter(({ type }) => type === 'trun').forEach((trun) => {
            const flags = view.getUint32(trun.start) & 0xffffff;
            const count = view.getUint32(trun.start + 4);
            let offset = trun.start + 8;
            if (flags & 0x01) {
                // The data offset is counted from the start of the moof box.
                position = moof.start - 8 + view.getInt32(offset);
                offset += 4;
            }
            if (flags & 0x04) offset += 4;
            for (let sample = 0; sample < count; sample++) {
                if (flags & 0x100) offset += 4;
                let size = defaultSize;
                if (flags & 0x200) {
                    size = view.getUint32(offset);
                    offset += 4;
                }
                if (flags & 0x400) offset += 4;
                if (flags & 0x800) offset += 4;
                if (size <= 0 || position + size > segment.length) return;
                const length = size + 7;
                const frame = new Uint8Array(length);
                frame[0] = 0xff;
                frame[1] = 0xf1;
                frame[2] = ((config.objectType - 1) << 6) | (config.rateIndex << 2) | (config.channels >> 2);
                frame[3] = ((config.channels & 0x03) << 6) | (length >> 11);
                frame[4] = (length >> 3) & 0xff;
                frame[5] = ((length & 0x07) << 5) | 0x1f;
                frame[6] = 0xfc;
                frame.set(segment.subarray(position, position + size), 7);
                frames.push(frame);
                position += size;
            }
        });
    });
    if (frames.length === 0) return null;
    const stream = new Uint8Array(frames.reduce((total, frame) => total + frame.length, 0));
    let offset = 0;
    frames.forEach((frame) => {
        stream.set(frame, offset);
        offset += frame.length;
    });
    return stream;
};

let audioContext: AudioContext | null = null;
const getAudioContext = () => {
    if (audioContext === null) {
        // @ts-expect-error: webkitAudioContext only exists in older WebKit
        const Context: typeof AudioContext = window.AudioContext ?? window.webkitAudioContext;
        audioContext = new Context();
    }
    return audioContext;
};

const decode = (data: Uint8Array) => {
    const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    return new Promise<AudioBuffer>((resolve, reject) => {
        const result = getAudioContext().decodeAudioData(buffer, resolve, reject);
        if (result && typeof result.catch === 'function') result.catch(reject);
    });
};

// Loudness of the part of the sound where speech lives, per frame of the envelope.
const speechLoudness = (audio: AudioBuffer, frames: number) => {
    const length = audio.length;
    const mono = new Float32Array(length);
    for (let channel = 0; channel < audio.numberOfChannels; channel++) {
        const data = audio.getChannelData(channel);
        for (let index = 0; index < length; index++) mono[index] += data[index] / audio.numberOfChannels;
    }
    // One-pole filters: drop the rumble below ~300Hz and the hiss above ~3kHz.
    const high = Math.exp((-2 * Math.PI * 300) / audio.sampleRate);
    const low = 1 - Math.exp((-2 * Math.PI * 3000) / audio.sampleRate);
    const values = new Float32Array(frames);
    const perFrame = length / frames;
    let previous = 0;
    let highPassed = 0;
    let lowPassed = 0;
    for (let frame = 0; frame < frames; frame++) {
        const from = Math.floor(frame * perFrame);
        const to = Math.min(length, Math.floor((frame + 1) * perFrame));
        let energy = 0;
        for (let index = from; index < to; index++) {
            highPassed = high * (highPassed + mono[index] - previous);
            previous = mono[index];
            lowPassed += low * (highPassed - lowPassed);
            energy += lowPassed * lowPassed;
        }
        values[frame] = to > from ? Math.sqrt(energy / (to - from)) : 0;
    }
    return values;
};

// Speech loudness between two video times (ms), scaled to 0..1.
const fetchSpeechEnvelope = async (playlistURL: string, from: number, to: number, signal?: AbortSignal): Promise<Envelope | null> => {
    const playlist = await fetchPlaylist(playlistURL, signal);
    const segments = inRange(playlist, from, to);
    if (playlist.init === null || segments.length === 0) return null;
    const init = await fetchBytes(playlist.init, signal);
    const start = segments[0].start;
    const end = segments[segments.length - 1].end;
    const values = new Float32Array(Math.ceil((end - start) / ENVELOPE_STEP_MS));

    // One at a time: the server transcodes a track in order, and fails requests that jump around.
    const worker = async () => {
        for (const segment of segments) {
            const adts = toADTS(init, await retry(() => fetchBytes(segment.url, signal)));
            if (adts === null) continue;
            const frames = Math.round((segment.end - segment.start) / ENVELOPE_STEP_MS);
            const loudness = speechLoudness(await decode(adts), frames);
            values.set(loudness.subarray(0, Math.max(0, values.length - Math.round((segment.start - start) / ENVELOPE_STEP_MS))), Math.round((segment.start - start) / ENVELOPE_STEP_MS));
        }
    };
    await worker();

    // Scale by a high percentile, so a single bang does not flatten the speech.
    const sorted = Float32Array.from(values).sort();
    const peak = sorted[Math.floor(sorted.length * 0.95)] || sorted[sorted.length - 1];
    if (!(peak > 0)) return null;
    for (let index = 0; index < values.length; index++) values[index] = Math.min(1, values[index] / peak);
    return { start, step: ENVELOPE_STEP_MS, values };
};

// A playable piece of the audio track between two video times (ms).
const fetchAudioClip = async (playlistURL: string, from: number, to: number, signal?: AbortSignal) => {
    const playlist = await fetchPlaylist(playlistURL, signal);
    const segments = inRange(playlist, from, to);
    if (playlist.init === null || segments.length === 0) return null;
    const parts = [await fetchBytes(playlist.init, signal)];
    for (const segment of segments) {
        parts.push(await retry(() => fetchBytes(segment.url, signal)));
    }
    const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
    let offset = 0;
    parts.forEach((part) => {
        bytes.set(part, offset);
        offset += part.length;
    });
    return { start: segments[0].start, end: segments[segments.length - 1].end, bytes };
};

export type { MediaSession };

export { fetchAudioClip, fetchReferenceCues, fetchSpeechEnvelope, openMediaSession };
