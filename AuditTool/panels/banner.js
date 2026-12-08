import { THEMES, LANGUAGES, getSettings, setSetting, onSettingsChange, translateElement } from './settings.js';

const TEXT = {
    en: {
        options: 'Options',
        optionsTitle: 'Options',
        style: 'Style',
        language: 'Language',
        close: 'Close',
    },
    nl: {
        options: 'Opties',
        optionsTitle: 'Opties',
        style: 'Stijl',
        language: 'Taal',
        close: 'Sluiten',
    },
};

export function createBanner() {
    const root = document.createElement('header');
    root.className = 'app-banner';
    root.innerHTML = `
        <div class="app-logo" aria-hidden="true">LOGO</div>
        <span class="spacer"></span>
        <button class="btn options-button" type="button" aria-haspopup="dialog">
            <span aria-hidden="true">⚙</span> <span data-i18n="options"></span>
        </button>

        <dialog class="options-dialog">
            <form method="dialog">
                <h2 class="options-title" data-i18n="optionsTitle"></h2>

                <fieldset class="options-group">
                    <legend data-i18n="style"></legend>
                    <div class="theme-choices"></div>
                </fieldset>

                <fieldset class="options-group">
                    <legend data-i18n="language"></legend>
                    <div class="language-choices"></div>
                </fieldset>

                <div class="options-actions">
                    <button class="btn btn-primary" value="close" data-i18n="close"></button>
                </div>
            </form>
        </dialog>
    `;

    const dialog = root.querySelector('dialog');
    const themeChoices = root.querySelector('.theme-choices');
    const languageChoices = root.querySelector('.language-choices');
    
    function renderChoices() {
        const { theme, language } = getSettings();

        themeChoices.replaceChildren(...THEMES.map(t => {
            const label = document.createElement('label');
            label.className = 'theme-choice';
            const input = Object.assign(document.createElement('input'), {
                type: 'radio', name: 'theme', value: t.id, checked: t.id === theme,
            });
            const preview = document.createElement('span');
            preview.className = 'theme-preview';
            preview.dataset.themePreview = t.id;
            preview.innerHTML = '<i></i><i></i><i></i>';
            const name = document.createElement('span');
            name.textContent = t.name[language] || t.name.en;
            label.append(input, preview, name);
            return label;
        }));

        languageChoices.replaceChildren(...LANGUAGES.map(l => {
            const label = document.createElement('label');
            label.className = 'language-choice';
            const input = Object.assign(document.createElement('input'), {
                type: 'radio', name: 'language', value: l.id, checked: l.id === language,
            });
            const name = document.createElement('span');
            name.textContent = l.name;
            label.append(input, name);
            return label;
        }));

        translateElement(root, TEXT, language);
    }

    dialog.addEventListener('change', e => {
        if (e.target.name === 'theme') setSetting('theme', e.target.value);
        if (e.target.name === 'language') setSetting('language', e.target.value);
    });

    root.querySelector('.options-button').addEventListener('click', () => {
        renderChoices();
        dialog.showModal();
    });

    dialog.addEventListener('click', e => {
        if (e.target === dialog) dialog.close();
    });

    onSettingsChange(renderChoices);
    renderChoices();
    return root;
}
