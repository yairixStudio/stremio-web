// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const ReactDOM = require('react-dom');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const debounce = require('lodash.debounce');
const { useTranslation } = require('react-i18next');
const { default: useRouteFocused } = require('stremio/common/useRouteFocused');
const { useBinaryState } = require('stremio/common');
const { getInterfaceScale } = require('stremio/common/interfaceScale');
const { Button, Slider } = require('stremio/components');
const formatTime = require('./formatTime');
const styles = require('./styles');

const formatLiveDelay = (delay) => `−${formatTime(Math.max(0, delay)).replace(/^00:/, '').replace(/^0(?=\d:)/, '')}`;

// Wait for the pointer to rest before asking the server for a picture.
const THUMBNAIL_DELAY_MS = 120;
const THUMBNAILS_KEPT = 150;

const SeekBar = ({ className, time, duration, buffered, onSeekRequested, onPlayRequested, introOutro, playbackSpeed, live, liveTiming, seekable, paused, buffering, getThumbnailURL }) => {
    const { t } = useTranslation();
    const minimum = live && seekable ? liveTiming.start : 0;
    const maximum = live ? seekable ? liveTiming.end : 100 : duration;
    const disabled = !seekable || !Number.isFinite(time) || !Number.isFinite(maximum) || maximum <= minimum;
    const routeFocused = useRouteFocused();
    const sliderRef = React.useRef(null);
    const [seekTime, setSeekTime] = React.useState(null);
    const [hover, setHover] = React.useState(null);
    const thumbnailURL = hover !== null && !live && typeof getThumbnailURL === 'function' ? getThumbnailURL(hover.time) : null;
    const [thumbnail, setThumbnail] = React.useState(null);
    const thumbnails = React.useRef(new Map());
    const wantedThumbnail = React.useRef(null);
    React.useEffect(() => {
        wantedThumbnail.current = thumbnailURL;
        if (thumbnailURL === null) {
            setThumbnail(null);
            return;
        }
        if (thumbnails.current.has(thumbnailURL)) {
            setThumbnail(thumbnailURL);
            return;
        }
        const timeout = setTimeout(() => {
            const image = new Image();
            image.onload = () => {
                // Loaded pictures are kept, so going back over them is instant.
                thumbnails.current.set(thumbnailURL, image);
                if (thumbnails.current.size > THUMBNAILS_KEPT) {
                    thumbnails.current.delete(thumbnails.current.keys().next().value);
                }
                if (wantedThumbnail.current === thumbnailURL) setThumbnail(thumbnailURL);
            };
            image.src = thumbnailURL;
        }, THUMBNAIL_DELAY_MS);
        return () => clearTimeout(timeout);
    }, [thumbnailURL]);
    const displayedTime = seekTime !== null ? seekTime : time;
    const behindLive = live && seekable && Number.isFinite(displayedTime) && maximum - displayedTime > liveTiming.tolerance;
    const currentTime = live && !behindLive ? maximum : displayedTime;

    const [remainingTimeMode,,, toggleRemainingTimeMode] = useBinaryState(false);
    const resetTimeDebounced = React.useCallback(debounce(() => {
        setSeekTime(null);
    }, 1500), []);
    const onSlide = React.useCallback((time) => {
        resetTimeDebounced.cancel();
        setHover(null);
        setSeekTime(time);
    }, []);
    const onMouseMove = React.useCallback((event) => {
        if (disabled || sliderRef.current === null) {
            return;
        }

        const { x, y, width } = sliderRef.current.getBoundingClientRect();
        const position = Math.min(Math.max((event.clientX - x) / width, 0), 1);
        const scale = getInterfaceScale();
        setHover({ time: minimum + position * (maximum - minimum), x: (x + position * width) / scale, y: y / scale });
    }, [disabled, minimum, maximum]);
    const onMouseLeave = React.useCallback(() => {
        setHover(null);
    }, []);
    const onComplete = React.useCallback((time) => {
        resetTimeDebounced();
        setSeekTime(time);
        if (typeof onSeekRequested === 'function') {
            onSeekRequested(time);
        }
    }, [onSeekRequested]);
    const goLive = () => {
        if (disabled) return;
        onComplete(maximum);
        if (typeof onPlayRequested === 'function') onPlayRequested();
    };
    React.useLayoutEffect(() => {
        if (!routeFocused || disabled) {
            resetTimeDebounced.cancel();
            setSeekTime(null);
            setHover(null);
        }
    }, [routeFocused, disabled]);
    React.useEffect(() => {
        return () => {
            resetTimeDebounced.cancel();
        };
    }, []);
    return (
        <div className={classnames(className, styles['seek-bar-container'], { 'active': seekTime !== null })}>
            <div className={styles['label']}>
                {
                    live ?
                        behindLive ? <span className={styles['live-delay']}>{formatLiveDelay(maximum - displayedTime)}</span> :
                            <div className={classnames(styles['live-badge-layer'], { [styles['at-live']]: paused === false && !buffering })}>
                                <div className={styles['live-badge-label']}>{t('PLAYER_LIVE')}</div>
                            </div>
                        :
                        formatTime(currentTime)
                }
            </div>
            <div ref={sliderRef} className={styles['slider-wrapper']} onMouseMove={onMouseMove} onMouseLeave={onMouseLeave}>
                <Slider
                    className={classnames(styles['slider'], { 'active': seekTime !== null, [styles['live-slider']]: live })}
                    value={
                        !disabled ?
                            currentTime
                            :
                            live ?
                                maximum
                                :
                                0
                    }
                    buffered={
                        live ?
                            null
                            :
                            buffered
                    }
                    minimumValue={minimum}
                    maximumValue={maximum}
                    disabled={disabled}
                    onSlide={onSlide}
                    onComplete={onComplete}
                    introOutro={introOutro}
                />
                {
                    hover !== null && seekTime === null && !disabled ?
                        ReactDOM.createPortal(
                            <div className={classnames(styles['seek-tooltip'], { [styles['with-thumbnail']]: thumbnail !== null })} style={{ 'left': `${hover.x}px`, 'top': `${hover.y}px`, '--tooltip-x': `${hover.x}px` }}>
                                {thumbnail !== null ? <img className={classnames(styles['thumbnail'], { [styles['stale']]: thumbnail !== thumbnailURL })} src={thumbnail} alt={''} /> : null}
                                {live ? maximum - hover.time <= liveTiming.tolerance ? t('PLAYER_LIVE') : formatLiveDelay(maximum - hover.time) : formatTime(hover.time)}
                            </div>,
                            document.body
                        )
                        :
                        null
                }
            </div>
            {live ?
                <div className={styles['live-action']}>
                    {seekable && (behindLive || paused) && <Button className={styles['go-live']} role={'button'} onClick={goLive}>{t('PLAYER_GO_LIVE', { defaultValue: 'Go live' })}</Button>}
                </div>
                : <Button onClick={toggleRemainingTimeMode} tabIndex={-1}>
                    <div className={styles['label']}>
                        {remainingTimeMode && duration !== null && !isNaN(duration)
                            ? formatTime((duration - currentTime)/playbackSpeed, '-')
                            : formatTime(duration) }
                    </div>
                </Button>}
        </div>
    );
};

SeekBar.propTypes = {
    className: PropTypes.string,
    time: PropTypes.number,
    duration: PropTypes.number,
    buffered: PropTypes.number,
    onSeekRequested: PropTypes.func,
    onPlayRequested: PropTypes.func,
    introOutro: PropTypes.shape({
        intro: PropTypes.shape({
            from: PropTypes.number,
            to: PropTypes.number,
        }),
        outro: PropTypes.number,
    }),
    playbackSpeed: PropTypes.number,
    live: PropTypes.bool,
    liveTiming: PropTypes.shape({ start: PropTypes.number, end: PropTypes.number, tolerance: PropTypes.number }),
    seekable: PropTypes.bool,
    paused: PropTypes.bool,
    buffering: PropTypes.bool,
    getThumbnailURL: PropTypes.func
};

module.exports = SeekBar;
