import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import { Button } from 'stremio/components';
import { useInterval, useTimeout } from 'stremio/common';
import {
    getSubtitleDelayStepMultiplier,
    SUBTITLES_DELAY_REPEAT_DELAY_MS,
    SUBTITLES_DELAY_REPEAT_INTERVAL_MS,
} from '../../subtitleDelay';
import type { SliderSegment } from '../../subtitleDelay';
import styles from './Stepper.less';

const clamp = (value: number, min?: number, max?: number) => {
    const minClamped = typeof min === 'number' ? Math.max(value, min) : value;
    const maxClamped = typeof max === 'number' ? Math.min(minClamped, max) : minClamped;
    return maxClamped;
};

type SliderScale = {
    // value -> position in [0, 1]
    toPosition: (value: number) => number,
    // position in [0, 1] -> value
    fromPosition: (position: number) => number,
    // Dashes drawn instead of a solid track, as [start, end] positions.
    segments?: SliderSegment[],
    // Fill from the middle of the track (0.5) instead of from the start.
    centered?: boolean,
};

const SLIDER_RESOLUTION = 1000;

type Props = {
    className: string,
    label: string,
    value: number,
    unit?: string,
    step: number,
    min?: number,
    max?: number,
    disabled?: boolean,
    accelerate?: boolean,
    scale?: SliderScale,
    formatValue?: (value: number) => string,
    onChange: (value: number) => void,
};

const Stepper = ({ className, label, value, unit, step, min, max, disabled, accelerate = false, scale, formatValue, onChange }: Props) => {
    const { t } = useTranslation();

    const localValue = useRef(value);
    const holdStartedAt = useRef(0);
    const hasRepeated = useRef(false);

    const interval = useInterval(SUBTITLES_DELAY_REPEAT_INTERVAL_MS);
    const timeout = useTimeout(SUBTITLES_DELAY_REPEAT_DELAY_MS);

    const cancel = () => {
        interval.cancel();
        timeout.cancel();
    };

    const decreaseDisabled = useMemo(() => {
        return disabled || typeof value !== 'number' || (typeof min === 'number' && value <= min);
    }, [disabled, min, value]);

    const increaseDisabled = useMemo(() => {
        return disabled || typeof value !== 'number' || (typeof max === 'number' && value >= max);
    }, [disabled, max, value]);

    const valueLabel = useMemo(() => {
        if (disabled || typeof value !== 'number') return '--';
        return typeof formatValue === 'function' ? formatValue(value) : `${value}${unit}`;
    }, [disabled, value, unit, formatValue]);

    // A slider is shown when the stepper has a custom scale or a bounded range.
    const sliderScale = useMemo<SliderScale | null>(() => {
        if (scale) return scale;
        if (typeof min !== 'number' || typeof max !== 'number' || max <= min) return null;
        return {
            toPosition: (v) => (v - min) / (max - min),
            fromPosition: (p) => min + Math.round((p * (max - min)) / step) * step,
        };
    }, [scale, min, max, step]);

    const sliderDisabled = disabled || typeof value !== 'number';

    const position = useMemo(() => {
        if (!sliderScale || typeof value !== 'number') return 0;
        return Math.min(1, Math.max(0, sliderScale.toPosition(value)));
    }, [sliderScale, value]);

    const fill = useMemo(() => {
        const origin = sliderScale?.centered ? 0.5 : 0;
        return { start: Math.min(origin, position), end: Math.max(origin, position) };
    }, [sliderScale, position]);

    const onSliderChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
        if (!sliderScale) return;
        const next = sliderScale.fromPosition(parseInt(event.target.value, 10) / SLIDER_RESOLUTION);
        onChange(clamp(next, min, max));
    }, [sliderScale, min, max, onChange]);

    const updateValue = useCallback((delta: number) => {
        onChange(clamp(localValue.current + delta, min, max));
    }, [max, min, onChange]);

    const startRepeating = useCallback((direction: number) => {
        cancel();
        holdStartedAt.current = performance.now();
        hasRepeated.current = false;
        let repeatValue = localValue.current;

        timeout.start(() => interval.start(() => {
            if (!accelerate) {
                updateValue(direction * step);
                return;
            }

            hasRepeated.current = true;
            const heldFor = performance.now() - holdStartedAt.current;
            const multiplier = getSubtitleDelayStepMultiplier(heldFor);
            repeatValue = clamp(repeatValue + direction * step * multiplier, min, max);
            onChange(repeatValue);
        }));
    }, [accelerate, max, min, onChange, step, updateValue]);

    const onDecrementMouseDown = useCallback(() => {
        startRepeating(-1);
    }, [startRepeating]);

    const onDecrementMouseUp = useCallback(() => {
        cancel();
        if (!accelerate || !hasRepeated.current) updateValue(-step);
    }, [accelerate, step, updateValue]);

    const onIncrementMouseDown = useCallback(() => {
        startRepeating(1);
    }, [startRepeating]);

    const onIncrementMouseUp = useCallback(() => {
        cancel();
        if (!accelerate || !hasRepeated.current) updateValue(step);
    }, [accelerate, step, updateValue]);

    useEffect(() => {
        localValue.current = value;
    }, [value]);

    return (
        <div className={classNames(styles['stepper'], className)}>
            <div className={styles['header']}>
                <div className={styles['label']}>
                    { t(label) }
                </div>
                {
                    sliderScale ?
                        <div className={styles['header-value']}>
                            { valueLabel }
                        </div>
                        : null
                }
            </div>
            <div className={styles['content']}>
                <Button
                    className={classNames(styles['button'], { 'disabled': decreaseDisabled })}
                    onMouseDown={onDecrementMouseDown}
                    onMouseUp={onDecrementMouseUp}
                    onMouseLeave={cancel}
                >
                    <Icon className={styles['icon']} name={'remove'} />
                </Button>
                {
                    sliderScale ?
                        <div className={classNames(styles['slider'], { 'disabled': sliderDisabled })}>
                            {
                                sliderScale.segments ?
                                    sliderScale.segments.map(({ start, end }) => {
                                        const onStart = Math.max(start, fill.start);
                                        const onEnd = Math.min(end, fill.end);
                                        const filled = onEnd > onStart ? (onEnd - onStart) / (end - start) : 0;
                                        const filledFrom = filled > 0 ? (onStart - start) / (end - start) : 0;
                                        return (
                                            <div
                                                key={start}
                                                className={styles['segment']}
                                                style={{ left: `${start * 100}%`, width: `calc(${(end - start) * 100}% - 2px)` }}
                                            >
                                                <div className={styles['segment-fill']} style={{ left: `${filledFrom * 100}%`, width: `${filled * 100}%` }} />
                                            </div>
                                        );
                                    })
                                    :
                                    <div className={styles['track']}>
                                        <div className={styles['track-fill']} style={{ left: `${fill.start * 100}%`, width: `${(fill.end - fill.start) * 100}%` }} />
                                    </div>
                            }
                            <div className={styles['thumb']} style={{ left: `${position * 100}%` }} />
                            <input
                                className={styles['input']}
                                type={'range'}
                                min={0}
                                max={SLIDER_RESOLUTION}
                                step={1}
                                value={Math.round(position * SLIDER_RESOLUTION)}
                                disabled={sliderDisabled}
                                aria-label={t(label)}
                                aria-valuetext={valueLabel}
                                onChange={onSliderChange}
                            />
                        </div>
                        :
                        <div className={styles['value']}>
                            { valueLabel }
                        </div>
                }
                <Button
                    className={classNames(styles['button'], { 'disabled': increaseDisabled })}
                    onMouseDown={onIncrementMouseDown}
                    onMouseUp={onIncrementMouseUp}
                    onMouseLeave={cancel}
                >
                    <Icon className={styles['icon']} name={'add'} />
                </Button>
            </div>
        </div>
    );
};

export default Stepper;
