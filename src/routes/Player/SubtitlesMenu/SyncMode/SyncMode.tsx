// Copyright (C) 2017-2026 Smart code 203358507

import React, { forwardRef, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import { Button } from 'stremio/components';
import { stripHTML } from '../LiveSync/types';
import type { RawSubtitle } from '../LiveSync/types';
import {
    NUDGE_MS,
    delayForCueAt,
    delayForCueSwap,
    findNearestCue,
    formatSyncDelay,
    getLoopWindow,
} from './syncMath';
import type { Envelope } from './align';
import getFallback, { getAutoSyncStatusKey } from './strings';
import styles from './SyncMode.less';

// Do not seek again while the previous loop seek is still landing.
const SEEK_COOLDOWN_MS = 1500;

// Key caps are the same in every language.
const WAVEFORM_BARS = 160;

type AutoSyncInfo = { enabled: boolean, state: string, method: string | null };

const KEY_LABELS = { nudge: '↑ ↓', line: '← →', confirm: 'Enter' };

type Props = {
    className?: string,
    subtitles: RawSubtitle[],
    videoTime: number,
    delay: number,
    paused: boolean | null,
    playbackSpeed: number | null,
    autoSync: AutoSyncInfo,
    onAutoSyncChanged: (enabled: boolean) => void,
    loadWaveform: (from: number, to: number) => Promise<Envelope | null>,
    onDelayChanged: (value: number) => void,
    onSeek: (time: number) => void,
    onPlay: () => void,
    onClose: () => void,
};

const SyncMode = memo(forwardRef<HTMLDivElement, Props>(({ className, subtitles, videoTime, delay, paused, playbackSpeed, autoSync, onAutoSyncChanged, loadWaveform, onDelayChanged, onSeek, onPlay, onClose }: Props, ref) => {
    const { t, i18n } = useTranslation();
    const label = useCallback((key: string) => {
        return t(key, { defaultValue: getFallback(key, i18n.language) });
    }, [t, i18n.language]);

    const [loop] = useState(() => getLoopWindow(videoTime));
    const loopLength = loop.end - loop.start;
    const [selectedStart, setSelectedStart] = useState<number | null>(() => {
        const index = findNearestCue(subtitles, delay, videoTime);
        return index === -1 ? null : subtitles[index].startTime;
    });

    const selectedIndex = useMemo(() => {
        return subtitles.findIndex((cue) => cue.startTime === selectedStart);
    }, [subtitles, selectedStart]);
    const selectedCue = selectedIndex === -1 ? null : subtitles[selectedIndex];

    const originalDelay = useRef(delay);
    const originalAutoSync = useRef(autoSync.enabled);
    const confirmed = useRef(false);
    const latest = useRef({ delay, autoSync: autoSync.enabled, onDelayChanged, onAutoSyncChanged, onClose });
    latest.current = { delay, autoSync: autoSync.enabled, onDelayChanged, onAutoSyncChanged, onClose };

    // Loop: play the same clip again and again.
    const lastSeekAt = useRef(0);
    useEffect(() => {
        const outside = videoTime >= loop.end || videoTime < loop.start - 500;
        if (outside && Date.now() - lastSeekAt.current > SEEK_COOLDOWN_MS) {
            lastSeekAt.current = Date.now();
            onSeek(loop.start);
        }
    }, [videoTime, loop, onSeek]);

    useEffect(() => {
        if (paused) onPlay();
    }, []);

    // The speech loudness of the loop, drawn behind the lines.
    const [waveform, setWaveform] = useState<number[]>([]);
    useEffect(() => {
        let mounted = true;
        loadWaveform(loop.start, loop.end).then((envelope) => {
            if (!mounted || envelope === null) return;
            const bars = [];
            for (let bar = 0; bar < WAVEFORM_BARS; bar++) {
                const from = Math.floor((loop.start + (bar / WAVEFORM_BARS) * loopLength - envelope.start) / envelope.step);
                const to = Math.floor((loop.start + ((bar + 1) / WAVEFORM_BARS) * loopLength - envelope.start) / envelope.step);
                let peak = 0;
                for (let index = Math.max(0, from); index < Math.min(envelope.values.length, to); index++) {
                    peak = Math.max(peak, envelope.values[index]);
                }
                bars.push(peak);
            }
            setWaveform(bars);
        }).catch(() => null);
        return () => {
            mounted = false;
        };
    }, [loadWaveform, loop, loopLength]);

    const toggleAutoSync = useCallback(() => {
        onAutoSyncChanged(!autoSync.enabled);
    }, [onAutoSyncChanged, autoSync.enabled]);

    // Leaving without confirming restores the delay the user came with.
    useEffect(() => {
        return () => {
            if (confirmed.current) return;
            // Auto sync that was on keeps looking after the delay by itself.
            if (originalAutoSync.current) {
                if (!latest.current.autoSync) latest.current.onAutoSyncChanged(true);
                return;
            }
            if (latest.current.autoSync) latest.current.onAutoSyncChanged(false);
            if (latest.current.delay !== originalDelay.current) latest.current.onDelayChanged(originalDelay.current);
        };
    }, []);

    // Video time between two player updates, for a smooth playhead and exact taps.
    const clock = useRef({ time: videoTime, at: performance.now(), running: false, speed: 1 });
    clock.current = { time: videoTime, at: performance.now(), running: paused === false, speed: playbackSpeed ?? 1 };
    const getTime = useCallback(() => {
        const { time, at, running, speed } = clock.current;
        return running ? time + Math.min(performance.now() - at, 1000) * speed : time;
    }, []);

    const playheadRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        let frame = 0;
        const draw = () => {
            const position = Math.min(1, Math.max(0, (getTime() - loop.start) / loopLength));
            if (playheadRef.current) playheadRef.current.style.left = `${position * 100}%`;
            frame = requestAnimationFrame(draw);
        };
        frame = requestAnimationFrame(draw);
        return () => cancelAnimationFrame(frame);
    }, [getTime, loop, loopLength]);

    const nudge = useCallback((delta: number) => {
        latest.current.onDelayChanged(Math.round((latest.current.delay + delta) / NUDGE_MS) * NUDGE_MS);
    }, []);

    const tap = useCallback(() => {
        if (selectedCue === null) return;
        const time = Math.min(loop.end, Math.max(loop.start, getTime()));
        latest.current.onDelayChanged(delayForCueAt(selectedCue, time));
    }, [selectedCue, loop, getTime]);

    const selectOther = useCallback((direction: number) => {
        const next = subtitles[selectedIndex + direction];
        if (selectedCue === null || !next) return;
        setSelectedStart(next.startTime);
        latest.current.onDelayChanged(delayForCueSwap(selectedCue, next, latest.current.delay));
    }, [subtitles, selectedIndex, selectedCue]);

    const confirm = useCallback(() => {
        confirmed.current = true;
        latest.current.onClose();
    }, []);

    const cancel = useCallback(() => {
        latest.current.onClose();
    }, []);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            const actions: Record<string, () => void> = {
                'Space': tap,
                'ArrowUp': () => nudge(NUDGE_MS),
                'ArrowDown': () => nudge(-NUDGE_MS),
                'ArrowRight': () => selectOther(1),
                'ArrowLeft': () => selectOther(-1),
                'Enter': confirm,
                'NumpadEnter': confirm,
                'Escape': cancel,
            };
            const action = actions[event.code];
            if (!action) return;
            event.preventDefault();
            event.stopPropagation();
            if (event.repeat && (event.code === 'Space' || event.code === 'Enter' || event.code === 'Escape')) return;
            action();
        };
        const swallow = (event: KeyboardEvent) => {
            if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape'].includes(event.code)) {
                event.stopPropagation();
            }
        };
        document.addEventListener('keydown', onKeyDown, true);
        document.addEventListener('keyup', swallow, true);
        return () => {
            document.removeEventListener('keydown', onKeyDown, true);
            document.removeEventListener('keyup', swallow, true);
        };
    }, [tap, nudge, selectOther, confirm, cancel]);

    // Dragging the cue track moves all lines together, which is what a delay does.
    const drag = useRef<{ x: number, delay: number, width: number } | null>(null);
    const onPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, delay: latest.current.delay, width: event.currentTarget.getBoundingClientRect().width };
    }, []);
    const onPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
        if (drag.current === null || drag.current.width === 0) return;
        const moved = ((event.clientX - drag.current.x) / drag.current.width) * loopLength;
        latest.current.onDelayChanged(Math.round((drag.current.delay + moved) / 10) * 10);
    }, [loopLength]);
    const onPointerUp = useCallback(() => {
        drag.current = null;
    }, []);

    const blocks = useMemo(() => {
        return subtitles
            .filter((cue) => cue.endTime + delay > loop.start && cue.startTime + delay < loop.end)
            .map((cue) => ({
                key: cue.startTime,
                text: stripHTML(cue.text),
                selected: cue.startTime === selectedStart,
                left: ((cue.startTime + delay - loop.start) / loopLength) * 100,
                width: ((cue.endTime - cue.startTime) / loopLength) * 100,
            }));
    }, [subtitles, delay, loop, loopLength, selectedStart]);

    const stopMouseDown = useCallback((event: React.MouseEvent) => {
        event.stopPropagation();
    }, []);

    return (
        <div ref={ref} className={classNames(className, styles['sync-mode'])}>
            <div className={styles['status']} onMouseDown={stopMouseDown}>
                <div className={styles['dot']} />
                <div className={styles['title']}>{label('SUBTITLES_SYNC_MODE')}</div>
                <div className={styles['delay']}>
                    <Button className={styles['round-button']} title={label('SUBTITLES_SYNC_MODE_EARLIER')} onClick={() => nudge(-NUDGE_MS)}>
                        <Icon className={styles['icon']} name={'remove'} />
                    </Button>
                    <div className={styles['delay-value']}>{formatSyncDelay(delay)}</div>
                    <Button className={styles['round-button']} title={label('SUBTITLES_SYNC_MODE_LATER')} onClick={() => nudge(NUDGE_MS)}>
                        <Icon className={styles['icon']} name={'add'} />
                    </Button>
                </div>
                <Button className={classNames(styles['auto-button'], { [styles['active']]: autoSync.enabled })} title={autoSync.enabled ? label(getAutoSyncStatusKey(autoSync.state, autoSync.method)) : undefined} onClick={toggleAutoSync}>
                    {label('SUBTITLES_AUTO_SYNC')}
                </Button>
                <Button className={styles['confirm-button']} onClick={confirm}>{label('SUBTITLES_SYNC_MODE_CONFIRM')}</Button>
                <Button className={styles['round-button']} title={label('SUBTITLES_SYNC_MODE_CANCEL')} onClick={cancel}>
                    <Icon className={styles['icon']} name={'close'} />
                </Button>
            </div>
            <div className={styles['strip']} data-subtitles-sync-strip={''} onMouseDown={stopMouseDown}>
                <div
                    className={styles['timeline']}
                    role={'group'}
                    aria-label={label('SUBTITLES_SYNC_MODE_TIMELINE')}
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                >
                    {
                        waveform.length > 0 ?
                            <div className={styles['waveform']}>
                                {waveform.map((value, index) => (
                                    <div key={index} className={styles['bar']} style={{ height: `${Math.max(4, Math.round(value * 100))}%` }} />
                                ))}
                            </div>
                            :
                            null
                    }
                    {
                        blocks.map((block) => (
                            <div
                                key={block.key}
                                className={classNames(styles['cue'], { [styles['selected']]: block.selected })}
                                style={{ left: `${block.left}%`, width: `calc(${block.width}% - 2px)` }}
                                dir={'auto'}
                            >
                                {block.text}
                            </div>
                        ))
                    }
                    <div ref={playheadRef} className={styles['playhead']} />
                </div>
                {
                    autoSync.enabled ?
                        <div className={styles['auto-status']}>{label(getAutoSyncStatusKey(autoSync.state, autoSync.method))}</div>
                        :
                        null
                }
                <div className={styles['hints']}>
                    <div className={styles['hint']}><kbd>{label('SUBTITLES_SYNC_MODE_SPACE')}</kbd>{label('SUBTITLES_SYNC_MODE_KEY_TAP')}</div>
                    <div className={styles['hint']}><kbd>{KEY_LABELS.nudge}</kbd>{label('SUBTITLES_SYNC_MODE_KEY_NUDGE')}</div>
                    <div className={styles['hint']}><kbd>{KEY_LABELS.line}</kbd>{label('SUBTITLES_SYNC_MODE_KEY_LINE')}</div>
                    <div className={styles['hint']}><kbd>{KEY_LABELS.confirm}</kbd>{label('SUBTITLES_SYNC_MODE_KEY_CONFIRM')}</div>
                    <div className={styles['note']}>{label('SUBTITLES_SYNC_MODE_HINT')}</div>
                </div>
            </div>
        </div>
    );
}));

SyncMode.displayName = 'SyncMode';

export default SyncMode;
