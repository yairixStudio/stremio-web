// Copyright (C) 2017-2026 Smart code 203358507

// Pictures of the video at other times, made by the streaming server, for the seek bar preview.

import { useCallback, useEffect, useState } from 'react';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const convertStream = require('@stremio/stremio-video/src/withStreamingServer/convertStream');

// Times closer than this share one picture.
const THUMBNAIL_STEP_MS = 10 * 1000;

const useSeekThumbnails = (serverURL: string | null, stream: unknown | null, enabled: boolean) => {
    const [mediaURL, setMediaURL] = useState<string | null>(null);

    useEffect(() => {
        setMediaURL(null);
        if (!enabled || serverURL === null || !stream) return;
        let current = true;
        (convertStream(serverURL, stream, null, null) as Promise<{ url: string }>)
            .then(({ url }) => {
                if (current) setMediaURL(url);
            })
            .catch(() => null);
        return () => {
            current = false;
        };
    }, [serverURL, stream, enabled]);

    return useCallback((time: number) => {
        if (serverURL === null || mediaURL === null || !Number.isFinite(time)) return null;
        const url = new URL('/thumb.jpg', serverURL);
        url.searchParams.set('from', mediaURL);
        url.searchParams.set('at', String(Math.max(0, Math.round(time / THUMBNAIL_STEP_MS) * THUMBNAIL_STEP_MS / 1000)));
        return url.toString();
    }, [serverURL, mediaURL]);
};

export default useSeekThumbnails;
