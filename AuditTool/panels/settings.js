const STORAGE_KEY = 'audit-tool:settings';
const OLD_LANGUAGE_KEY = 'audit-tool:tests-language';

export const THEMES = [
    { id: 'dark', name: { en: 'Dark', nl: 'Donker' } },
    { id: 'light', name: { en: 'Light', nl: 'Licht' } },
    { id: 'midnight', name: { en: 'Midnight', nl: 'Middernacht' } },
    { id: 'contrast', name: { en: 'High contrast', nl: 'Hoog contrast' } },
];

export const LANGUAGES = [
    { id: 'en', name: 'English' },
    { id: 'nl', name: 'Nederlands' },
];

const DEFAULTS = { theme: 'dark', language: 'en' };
const events = new EventTarget();
let settings = load();
apply();

export function getSettings() {
    return { ...settings };
}

export function setSetting(key, value) {
    if (settings[key] === value) return;
    settings = { ...settings, [key]: value };
    save();
    apply();
    events.dispatchEvent(new CustomEvent('change', { detail: getSettings() }));
}

export function onSettingsChange(callback) {
    events.addEventListener('change', e => callback(e.detail));
}

export function translateElement(root, texts, language = settings.language) {
    const dict = texts[language] || texts.en;
    const text = key => dict[key] ?? texts.en[key] ?? key;
    root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = text(el.dataset.i18n); });
    root.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = text(el.dataset.i18nTitle); });
    root.querySelectorAll('[data-i18n-placeholder]').forEach(el => { el.placeholder = text(el.dataset.i18nPlaceholder); });
}

function apply() {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.lang = settings.language;
}

function load() {
    const result = { ...DEFAULTS };
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
        if (saved && THEMES.some(t => t.id === saved.theme)) result.theme = saved.theme;
        if (saved && LANGUAGES.some(l => l.id === saved.language)) result.language = saved.language;
        else {
            const old = localStorage.getItem(OLD_LANGUAGE_KEY);
            if (LANGUAGES.some(l => l.id === old)) result.language = old;
        }
    } catch { /* storage unavailable */ }
    return result;
}

function save() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch { /* storage unavailable */ }
}
