// Copyright (C) 2017-2026 Smart code 203358507

// Fallback texts, used until these keys exist in stremio-translations.
const STRINGS: Record<string, Record<string, string>> = {
    en: {
        SUBTITLES_SYNC_MODE: 'Sync mode',
        SUBTITLES_SYNC_MODE_OPEN: 'Sync by ear',
        SUBTITLES_SYNC_MODE_EARLIER: 'Subtitles earlier',
        SUBTITLES_SYNC_MODE_LATER: 'Subtitles later',
        SUBTITLES_SYNC_MODE_CONFIRM: 'Confirm',
        SUBTITLES_SYNC_MODE_CANCEL: 'Cancel',
        SUBTITLES_SYNC_MODE_TIMELINE: 'Subtitle line position in the loop',
        SUBTITLES_SYNC_MODE_KEY_TAP: 'Spoken now',
        SUBTITLES_SYNC_MODE_KEY_NUDGE: 'Fine tune',
        SUBTITLES_SYNC_MODE_KEY_LINE: 'Other line',
        SUBTITLES_SYNC_MODE_KEY_CONFIRM: 'Confirm',
        SUBTITLES_SYNC_MODE_HINT: 'The clip loops. You can also drag the line.',
        SUBTITLES_SYNC_MODE_SPACE: 'Space',
        SUBTITLES_AUTO_SYNC: 'Auto sync',
        SUBTITLES_AUTO_SYNC_OFF: 'Off',
        SUBTITLES_AUTO_SYNC_ANALYSING: 'Analysing…',
        SUBTITLES_AUTO_SYNC_SYNCED_SUBTITLES: 'On, by the embedded subtitles',
        SUBTITLES_AUTO_SYNC_SYNCED_AUDIO: 'On, by the speech',
        SUBTITLES_AUTO_SYNC_UNSURE: 'No clear match yet, still trying',
        SUBTITLES_AUTO_SYNC_UNAVAILABLE: 'Not available for this video',
        SUBTITLES_AUTO_SYNC_BIAS: 'your correction',
        SUBTITLES_AUTO_SYNC_RATE: 'subtitles speed',
    },
    he: {
        SUBTITLES_SYNC_MODE: 'מצב סנכרון',
        SUBTITLES_SYNC_MODE_OPEN: 'סנכרון לפי שמיעה',
        SUBTITLES_SYNC_MODE_EARLIER: 'להקדים את הכתוביות',
        SUBTITLES_SYNC_MODE_LATER: 'לאחר את הכתוביות',
        SUBTITLES_SYNC_MODE_CONFIRM: 'אישור',
        SUBTITLES_SYNC_MODE_CANCEL: 'ביטול',
        SUBTITLES_SYNC_MODE_TIMELINE: 'מיקום שורת הכתוביות בלופ',
        SUBTITLES_SYNC_MODE_KEY_TAP: 'עכשיו נאמר',
        SUBTITLES_SYNC_MODE_KEY_NUDGE: 'כוונון עדין',
        SUBTITLES_SYNC_MODE_KEY_LINE: 'שורה אחרת',
        SUBTITLES_SYNC_MODE_KEY_CONFIRM: 'אישור',
        SUBTITLES_SYNC_MODE_HINT: 'הקטע מתנגן בלופ. אפשר גם לגרור את השורה.',
        SUBTITLES_SYNC_MODE_SPACE: 'רווח',
        SUBTITLES_AUTO_SYNC: 'סנכרון אוטומטי',
        SUBTITLES_AUTO_SYNC_OFF: 'כבוי',
        SUBTITLES_AUTO_SYNC_ANALYSING: 'מנתח…',
        SUBTITLES_AUTO_SYNC_SYNCED_SUBTITLES: 'פועל, לפי הכתוביות המוטמעות',
        SUBTITLES_AUTO_SYNC_SYNCED_AUDIO: 'פועל, לפי הדיבור',
        SUBTITLES_AUTO_SYNC_UNSURE: 'אין עדיין התאמה ברורה, ממשיך לנסות',
        SUBTITLES_AUTO_SYNC_UNAVAILABLE: 'לא זמין לסרטון הזה',
        SUBTITLES_AUTO_SYNC_BIAS: 'התיקון שלך',
        SUBTITLES_AUTO_SYNC_RATE: 'מהירות הכתוביות',
    },
};

const getFallback = (key: string, language: string | undefined) => {
    const short = (language ?? 'en').slice(0, 2).toLowerCase();
    return STRINGS[short]?.[key] ?? STRINGS.en[key] ?? key;
};

// Translation key that describes what auto sync is doing now.
const getAutoSyncStatusKey = (state: string, method: string | null) => {
    if (state === 'synced') return method === 'audio' ? 'SUBTITLES_AUTO_SYNC_SYNCED_AUDIO' : 'SUBTITLES_AUTO_SYNC_SYNCED_SUBTITLES';
    return `SUBTITLES_AUTO_SYNC_${state.toUpperCase()}`;
};

// The status of auto sync as a sentence, with the user's own correction when there is one.
const describeAutoSync = (autoSync: { state: string, method: string | null, bias?: number, rate?: number }, label: (key: string) => string) => {
    const rate = autoSync.rate ?? 1;
    const speed = autoSync.state === 'synced' && rate !== 1 ? ` · ${label('SUBTITLES_AUTO_SYNC_RATE')} ×${(1 / rate).toFixed(3)}` : '';
    const status = label(getAutoSyncStatusKey(autoSync.state, autoSync.method)) + speed;
    const bias = autoSync.bias ?? 0;
    if (autoSync.state !== 'synced' || Math.abs(bias) < 20) return status;
    return `${status} · ${label('SUBTITLES_AUTO_SYNC_BIAS')} ${bias > 0 ? '+' : '-'}${(Math.abs(bias) / 1000).toFixed(2)}s`;
};

export { describeAutoSync, getAutoSyncStatusKey };

export default getFallback;
