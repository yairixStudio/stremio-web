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
    },
};

const getFallback = (key: string, language: string | undefined) => {
    const short = (language ?? 'en').slice(0, 2).toLowerCase();
    return STRINGS[short]?.[key] ?? STRINGS.en[key] ?? key;
};

export default getFallback;
