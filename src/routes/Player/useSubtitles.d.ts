// Copyright (C) 2017-2026 Smart code 203358507

type SubtitleTrack = {
    id: string,
    lang: string,
    label?: string | null,
    origin?: string,
    url?: string | null,
    fallbackUrl?: string | null,
    embedded?: boolean,
    local?: boolean,
    exclusive?: boolean,
    ass?: boolean,
    buffer?: ArrayBuffer,
};

type SubtitleSource = 'embedded' | 'external';

type RawSubtitle = {
    startTime: number,
    endTime: number,
    text: string,
    isCurrent: boolean,
};

type VideoSubtitleState = {
    stream: unknown | null,
    time: number | null,
    paused: boolean | null,
    playbackSpeed: number | null,
    subtitlesTracks: SubtitleTrack[],
    selectedSubtitlesTrackId: string | null,
    subtitlesOffset: number | null,
    subtitlesSize: number | null,
    extraSubtitlesTracks: SubtitleTrack[],
    selectedExtraSubtitlesTrackId: string | null,
    extraSubtitlesOffset: number | null,
    extraSubtitlesDelay: number | null,
    extraSubtitlesSize: number | null,
    extraSubtitlesPreview: RawSubtitle[],
    assSubtitlesStylingActive: boolean,
};

type VideoEvents = {
    on: (event: string, listener: (...args: any[]) => void) => void,
    off: (event: string, listener: (...args: any[]) => void) => void,
};

type VideoController = {
    events: VideoEvents,
    state: VideoSubtitleState,
    addExtraSubtitlesTracks: (tracks: SubtitleTrack[]) => void,
    addLocalSubtitles: (filename: string, buffer: ArrayBuffer) => void,
    setSubtitlesTrack: (id: string | null) => void,
    setExtraSubtitlesTrack: (id: string | null) => void,
    setSubtitlesDelay: (delay: number) => void,
    setTime: (time: number) => void,
    setSubtitlesSize: (size: number) => void,
    setSubtitlesOffset: (offset: number) => void,
    setSubtitlesTextColor: (color: string) => void,
    setSubtitlesBackgroundColor: (color: string) => void,
    setSubtitlesOutlineColor: (color: string) => void,
    setSubtitlesBold: (bold: boolean) => void,
};

type UseSubtitlesArgs = {
    player: Player,
    video: VideoController,
    settings: Settings,
    streamStateChanged: (state: Partial<StreamState>) => void,
    menusOpen: boolean,
    closeMenus: () => void,
    closeSubtitlesMenu: () => void,
    toggleSubtitlesMenu: () => void,
    closeButtonsMenu: () => void,
    openLiveSyncMenu: () => void,
    openSyncMode: () => void,
    streamingServerURL: string | null,
    autoSyncSupported: boolean,
};

type SubtitlesMenuProps = {
    subtitlesLanguage: string | null,
    interfaceLanguage: string,
    subtitlesTracks: SubtitleTrack[],
    selectedSubtitlesTrackId: string | null,
    subtitlesOffset: number | null,
    subtitlesSize: number | null,
    extraSubtitlesTracks: SubtitleTrack[],
    selectedExtraSubtitlesTrackId: string | null,
    extraSubtitlesOffset: number | null,
    extraSubtitlesDelay: number | null,
    extraSubtitlesSize: number | null,
    hasExtraSubtitlesPreview: boolean,
    assSubtitlesStylingActive: boolean,
    onSubtitlesTrackSelected: (track: SubtitleTrack | null) => void,
    onExtraSubtitlesTrackSelected: (track: SubtitleTrack | null) => void,
    onSubtitlesOffsetChanged: (offset: number) => void,
    onSubtitlesSizeChanged: (size: number) => void,
    onExtraSubtitlesOffsetChanged: (offset: number) => void,
    onExtraSubtitlesDelayChanged: (delay: number) => void,
    onExtraSubtitlesSizeChanged: (size: number) => void,
    onOpenLiveSync: () => void,
    onOpenSyncMode: () => void,
    autoSync: AutoSyncInfo,
    onAutoSyncChanged: (enabled: boolean) => void,
};

type LiveSyncMenuProps = {
    subtitles: RawSubtitle[],
    videoTime: number,
    delay: number,
    onDelayChanged: (delay: number) => void,
};

type AutoSyncInfo = {
    enabled: boolean,
    state: 'off' | 'analysing' | 'synced' | 'unsure' | 'unavailable',
    method: 'subtitles' | 'audio' | null,
    // The user's own correction (ms) that is added to what auto sync finds.
    bias: number,
    // How much slower than the video the subtitles run (1 = the same speed).
    rate: number,
};

type SyncModeProps = LiveSyncMenuProps & {
    autoSync: AutoSyncInfo,
    onAutoSyncChanged: (enabled: boolean) => void,
    loadWaveform: (from: number, to: number) => Promise<{ start: number, step: number, values: Float32Array } | null>,
    paused: boolean | null,
    playbackSpeed: number | null,
    onSeek: (time: number) => void,
};

type UseSubtitlesResult = {
    streamSubtitles: SubtitleTrack[],
    allSubtitleTracks: SubtitleTrack[],
    extraSubtitleTracks: SubtitleTrack[],
    selectedExtraSubtitleTrackId: string | null,
    subtitlesMenuProps: SubtitlesMenuProps,
    liveSyncMenuProps: LiveSyncMenuProps,
    syncModeProps: SyncModeProps,
};
