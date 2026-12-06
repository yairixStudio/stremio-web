// Copyright (C) 2017-2026 Smart code 203358507

// A local diary of the subtitles sync of one viewing: what auto sync decided, what the user
// corrected, and the material around every correction. It is posted to the server that serves
// this personal build, which stores it on this computer only, for later study of the algorithm.

const available = typeof window !== 'undefined' && window.location.hostname === 'localhost' && window.location.port === '8081';

let session: string | null = null;
let failed = false;
let queue: Promise<unknown> = Promise.resolve();

const post = (path: string, body: BodyInit, type: string) => {
    if (!available || failed || session === null) return;
    const url = `/journal/${session}/${path}`;
    queue = queue.then(() => fetch(url, { method: 'POST', headers: { 'Content-Type': type }, body }))
        .then((response) => {
            if (!response.ok) failed = true;
        })
        .catch(() => {
            failed = true;
        });
};

const slug = (text: string) => text.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'video';

const journal = {
    // Starts the diary of a video. Every later entry goes to it.
    begin: (title: string | null, details: Record<string, unknown>) => {
        if (!available) return;
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        session = `${stamp}_${slug(title ?? '')}`;
        failed = false;
        journal.event('session', { title, ...details });
    },
    event: (type: string, data: Record<string, unknown>) => {
        post('events', JSON.stringify({ type, at: new Date().toISOString(), ...data }), 'application/json');
    },
    audio: (name: string, bytes: Uint8Array) => {
        post(`audio/${name}`, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, 'application/octet-stream');
    },
};

// Numbers between 0 and 1 as compact text.
const packUnit = (values: Float32Array) => {
    let binary = '';
    for (const value of values) binary += String.fromCharCode(Math.round(Math.max(0, Math.min(1, value)) * 255));
    return btoa(binary);
};

export { packUnit };

export default journal;
