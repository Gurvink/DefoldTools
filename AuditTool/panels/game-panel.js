import { getSettings, onSettingsChange, translateElement } from './settings.js';

const CACHE_NAME = 'audit-tool-game';
const APP_BASE = new URL('../', import.meta.url);
const BRIDGE_URL = new URL('bridge.js', APP_BASE).href;
const SIZES_URL = new URL('./sizes.json', import.meta.url).href;
const SIZE_STORAGE_KEY = 'audit-tool:game-size';
const ZOOM_STORAGE_KEY = 'audit-tool:game-zoom';
const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
const RECENT_STORAGE_KEY = 'audit-tool:recent';
const GAME_DATE_STORAGE_KEY = 'audit-tool:game-date';
const MAX_RECENT = 10;
const UPLOAD_CONCURRENCY = 6;

// Where dropped builds live: 'sw' = Cache Storage served by sw.js (https or localhost),
// 'server' = uploaded to the Node server (plain http, where browsers block service workers).
let storageMode = null;

const MIME_TYPES = {
    html: 'text/html; charset=utf-8',
    js: 'text/javascript; charset=utf-8',
    mjs: 'text/javascript; charset=utf-8',
    css: 'text/css; charset=utf-8',
    json: 'application/json',
    wasm: 'application/wasm',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    svg: 'image/svg+xml',
    ico: 'image/x-icon',
    webp: 'image/webp',
    txt: 'text/plain; charset=utf-8',
    xml: 'application/xml',
    mp3: 'audio/mpeg',
    ogg: 'audio/ogg',
    wav: 'audio/wav',
    woff: 'font/woff',
    woff2: 'font/woff2',
    ttf: 'font/ttf',
};

const TEXT = {
    en: {
        title: 'Game',
        sizeTitle: 'Screen size (from panels/sizes.json)',
        fitPanel: 'Fit panel',
        addSize: '+ Add size…',
        addSizeTitle: 'Add screen size',
        addSizeHint: 'Width and height in pixels. It is saved to panels/sizes.json.',
        sizeName: 'Name (optional)',
        sizeWidth: 'Width (px)',
        sizeHeight: 'Height (px)',
        cancel: 'Cancel',
        add: 'Add',
        noSizesApi: 'This server cannot save sizes. Start the tool with "npm start", or restart Vite so it picks up vite.config.mjs.',
        rotateTitle: 'Swap width and height',
        zoomOut: 'Zoom out',
        zoomIn: 'Zoom in',
        zoomFitted: 'Fitted to the panel',
        zoomClickToFit: 'Click to fit to the panel',
        reload: 'Reload',
        fullscreen: 'Fullscreen',
        unload: 'Unload',
        newTab: 'Open the game in new tab',
        pausedBlocker: 'The game is paused. Press Continue to resume.',
        continue: 'Continue ▶',
        gamePaused: 'Game paused',
        checkHighlighted: 'check the highlighted tests',
        pressContinue: 'press Continue to resume',
        dropHere: 'Drop a build here',
        dropHint: 'The bundle folder, or a .zip of it',
        chooseFolder: 'Choose folder…',
        chooseZip: 'Choose .zip…',
        orLink: 'or open a link to a hosted build',
        open: 'Open',
        recent: 'Recent',
        clear: 'Clear',
        openLink: label => `Open ${label}`,
        openStored: label => `Open the stored copy of ${label}`,
        removeRecent: 'Remove from Recent',
        noLongerStored: (name, kind) => `"${name}" is no longer stored. Drop the ${kind === 'zip' ? '.zip' : 'folder'} again to open it.`,
        readingFiles: 'Reading files…',
        preparingBuild: 'Preparing build…',
        uploadingBuild: (done, total) => `Uploading build to the server (${done}/${total} files)…`,
        openedAsFile: 'This page must be served by the Audit Tool server (run "npm start"), not opened as a file.',
        needsServer: 'Over http this tool needs its own server: start it with "npm start" and open that address. On other hosting, open the tool via https.',
        connecting: 'Connecting…',
        justNow: 'just now',
        minutesAgo: n => `${n} min ago`,
        hoursAgo: n => `${n} h ago`,
        gameDateTitle: 'Force the date the game sees (empty = real date). Reloads the game.',
        resetSave: 'Reset today',
        resetSaveTip: 'Reset the saved data for today.',
    },
    nl: {
        title: 'Game',
        sizeTitle: 'Schermgrootte (uit panels/sizes.json)',
        fitPanel: 'Paneel vullen',
        addSize: '+ Formaat toevoegen…',
        addSizeTitle: 'Schermformaat toevoegen',
        addSizeHint: 'Breedte en hoogte in pixels. Wordt opgeslagen in panels/sizes.json.',
        sizeName: 'Naam (optioneel)',
        sizeWidth: 'Breedte (px)',
        sizeHeight: 'Hoogte (px)',
        cancel: 'Annuleren',
        add: 'Toevoegen',
        noSizesApi: 'Deze server kan geen formaten opslaan. Start de tool met "npm start", of herstart Vite zodat vite.config.mjs wordt geladen.',
        rotateTitle: 'Breedte en hoogte omwisselen',
        zoomOut: 'Uitzoomen',
        zoomIn: 'Inzoomen',
        zoomFitted: 'Passend in het paneel',
        zoomClickToFit: 'Klik om passend te maken in het paneel',
        reload: 'Herladen',
        fullscreen: 'Volledig scherm',
        unload: 'Sluiten',
        newTab: 'Open het spel in een nieuw tabblad',
        pausedBlocker: 'De game is gepauzeerd. Klik op Doorgaan om verder te gaan.',
        continue: 'Doorgaan ▶',
        gamePaused: 'Game gepauzeerd',
        checkHighlighted: 'controleer de gemarkeerde tests',
        pressContinue: 'klik op Doorgaan om verder te gaan',
        dropHere: 'Sleep hier een build naartoe',
        dropHint: 'De bundelmap, of een .zip ervan',
        chooseFolder: 'Map kiezen…',
        chooseZip: '.zip kiezen…',
        orLink: 'of open een link naar een gehoste build',
        open: 'Openen',
        recent: 'Recent',
        clear: 'Wissen',
        openLink: label => `${label} openen`,
        openStored: label => `De opgeslagen kopie van ${label} openen`,
        removeRecent: 'Uit Recent verwijderen',
        noLongerStored: (name, kind) => `"${name}" is niet meer opgeslagen. Zet de ${kind === 'zip' ? '.zip' : 'map'} opnieuw neer om hem te openen.`,
        readingFiles: 'Bestanden lezen…',
        preparingBuild: 'Build voorbereiden…',
        uploadingBuild: (done, total) => `Build uploaden naar de server (${done}/${total} bestanden)…`,
        openedAsFile: 'Deze pagina moet via de Audit Tool-server geopend worden (start "npm start"), niet als bestand.',
        needsServer: 'Via http heeft deze tool zijn eigen server nodig: start hem met "npm start" en open dat adres. Op andere hosting open je de tool via https.',
        connecting: 'Verbinden…',
        justNow: 'zojuist',
        minutesAgo: n => `${n} min geleden`,
        hoursAgo: n => `${n} uur geleden`,
        gameDateTitle: 'Forceer de datum die de game ziet (leeg = echte datum). Herlaadt de game.',
        resetSave: 'Reset vandaag',
        resetSaveTip: 'Reset de opgeslagen data voor vandaag.',
    },
};

function tr(key, ...args) {
    const value = (TEXT[getSettings().language] || TEXT.en)[key] ?? TEXT.en[key];
    return typeof value === 'function' ? value(...args) : value;
}

export function createGamePanel({ bus } = {}) {
    const root = document.createElement('section');
    root.className = 'panel game-panel';
    root.innerHTML = `
        <header class="panel-header">
            <h2 class="panel-title" data-i18n="title"></h2>
            <span class="game-name"></span>
            <span class="spacer"></span>
            <button class="btn" data-action="reset" data-i18n="resetSave" data-i18n-title="resetSaveTip"></button>
            <input class="game-date" type="date" data-i18n-title="gameDateTitle">
            <select class="size-select" data-i18n-title="sizeTitle">
                <option value="" data-i18n="fitPanel"></option>
            </select>
            <button class="btn" data-action="rotate" data-i18n-title="rotateTitle" disabled>⟲</button>
            <span class="size-info"></span>
            <span class="zoom-controls" role="group" aria-label="Zoom">
                <button class="btn" type="button" data-action="zoom-out" data-i18n-title="zoomOut">−</button>
                <button class="btn zoom-label" type="button" data-action="zoom-fit"></button>
                <button class="btn" type="button" data-action="zoom-in" data-i18n-title="zoomIn">+</button>
            </span>
            <button class="btn" data-action="reload" data-i18n="reload" disabled></button>
            <button class="btn" data-action="fullscreen" data-i18n="fullscreen" disabled></button>
            <button class="btn" data-action="new-tab" data-i18n-title="newTab" aria-label="Open in new tab" disabled>↗</button>
            <button class="btn" data-action="unload" data-i18n="unload" disabled></button>
        </header>
        <div class="game-stage">
            <div class="pause-blocker" hidden data-i18n-title="pausedBlocker"></div>
            <!-- Floats over the game: taking up space would resize the game, which clears its screen. -->
            <div class="pause-bar" hidden>
                <span class="pause-icon">⏸</span>
                <span class="pause-text"></span>
                <button class="btn btn-primary" type="button" data-action="continue" data-i18n="continue"></button>
            </div>
            <dialog class="options-dialog size-dialog">
                <form method="dialog">
                    <h2 class="options-title" data-i18n="addSizeTitle"></h2>
                    <p class="size-hint" data-i18n="addSizeHint"></p>
                    <div class="size-fields">
                        <label><span data-i18n="sizeWidth"></span><input class="input" name="width" type="number" min="1" max="10000" step="1" required></label>
                        <span class="size-times">×</span>
                        <label><span data-i18n="sizeHeight"></span><input class="input" name="height" type="number" min="1" max="10000" step="1" required></label>
                    </div>
                    <label class="size-name"><span data-i18n="sizeName"></span><input class="input" name="name" type="text" maxlength="80" autocomplete="off"></label>
                    <span class="size-error" hidden></span>
                    <div class="options-actions size-actions">
                        <button class="btn" type="button" data-action="size-cancel" data-i18n="cancel"></button>
                        <button class="btn btn-primary" type="submit" data-i18n="add"></button>
                    </div>
                </form>
            </dialog>
            <div class="game-viewport">
                <div class="game-canvas">
                    <iframe class="game-frame" title="Game"
                        allow="autoplay; fullscreen; gamepad; clipboard-read; clipboard-write"
                        allowfullscreen></iframe>
                </div>
            </div>
            <div class="drop-zone">
                <strong data-i18n="dropHere"></strong>
                <span data-i18n="dropHint"></span>
                <div class="row">
                    <label class="btn"><span data-i18n="chooseFolder"></span><input type="file" webkitdirectory hidden data-input="folder"></label>
                    <label class="btn"><span data-i18n="chooseZip"></span><input type="file" accept=".zip" hidden data-input="zip"></label>
                </div>
                <span data-i18n="orLink"></span>
                <form class="url-form">
                    <input class="input" type="text" inputmode="url" spellcheck="false" placeholder="https://example.com/mygame/index.html" autocomplete="off">
                    <button class="btn" type="submit" data-i18n="open"></button>
                </form>
                <span class="status"></span>
                <div class="recent-note" hidden></div>
                <div class="recent-view" hidden>
                    <div class="recent-toolbar">
                        <span data-i18n="recent"></span>
                        <button class="btn" type="button" data-action="clear-recent" data-i18n="clear"></button>
                    </div>
                    <ul class="recent-list"></ul>
                </div>
            </div>
        </div>
    `;

    const stage = root.querySelector('.game-stage');
    const frame = root.querySelector('iframe');
    const dropZone = root.querySelector('.drop-zone');
    const status = root.querySelector('.status');
    const nameLabel = root.querySelector('.game-name');
    const buttons = {
        reset: root.querySelector('[data-action="reset"]'),
        reload: root.querySelector('[data-action="reload"]'),
        fullscreen: root.querySelector('[data-action="fullscreen"]'),
        newTab: root.querySelector('[data-action="new-tab"]'),
        unload: root.querySelector('[data-action="unload"]'),
    };

    let current = null;
    const storageReady = prepareStorage();
    storageReady.catch(err => setStatus(err.message || String(err), true));

    const emit = (type, detail) => bus?.dispatchEvent(new CustomEvent(type, { detail }));
    const emitGameEvent = (type, name, data, level) => emit('game:event', { type, name, data, level });

    function setStatus(text, isError = false) {
        status.textContent = text;
        dropZone.classList.toggle('error', isError);
    }

    function showDropZone(show) {
        dropZone.style.display = show ? '' : 'none';
    }


    const sizeSelect = root.querySelector('.size-select');
    const sizeInfo = root.querySelector('.size-info');
    const rotateButton = root.querySelector('[data-action="rotate"]');
    let sizes = [];
    let sizeChoice = loadSizeChoice();

    function selectedSize() {
        const size = sizes.find(s => s.name === sizeChoice.name);
        if (!size) return null;
        return sizeChoice.rotated
            ? { name: size.name, width: size.height, height: size.width }
            : { name: size.name, width: size.width, height: size.height };
    }

    const viewport = root.querySelector('.game-viewport');
    const canvas = root.querySelector('.game-canvas');
    const zoomLabel = root.querySelector('[data-action="zoom-fit"]');
    let zoom = loadZoom();
    let currentScale = 1;
    let frozenSize = null;

    function applySize() {
        const size = selectedSize();
        rotateButton.disabled = !size;
        rotateButton.classList.toggle('active', !!size && sizeChoice.rotated);
        sizeInfo.textContent = size ? `${size.width}×${size.height}` : '';

        const width = size ? size.width : (frozenSize?.width ?? stage.clientWidth);
        const height = size ? size.height : (frozenSize?.height ?? stage.clientHeight);
        const margin = 16;
        const fitScale = size
            ? Math.min(1, (stage.clientWidth - margin) / width, (stage.clientHeight - margin) / height)
            : 1;
        const scale = Math.max(zoom === 'fit' ? fitScale : zoom, 0.01);
        currentScale = scale;

        const centerX = (viewport.scrollLeft + viewport.clientWidth / 2) / (canvas.offsetWidth || 1);
        const centerY = (viewport.scrollTop + viewport.clientHeight / 2) / (canvas.offsetHeight || 1);

        frame.style.width = `${width}px`;
        frame.style.height = `${height}px`;
        frame.style.transform = scale === 1 ? '' : `scale(${scale})`;
        canvas.style.width = `${Math.round(width * scale)}px`;
        canvas.style.height = `${Math.round(height * scale)}px`;
        stage.classList.toggle('sized', !!size || scale !== 1);

        viewport.scrollLeft = centerX * canvas.offsetWidth - viewport.clientWidth / 2;
        viewport.scrollTop = centerY * canvas.offsetHeight - viewport.clientHeight / 2;

        zoomLabel.textContent = `${Math.round(scale * 100)}%`;
        zoomLabel.classList.toggle('active', zoom === 'fit');
        zoomLabel.title = zoom === 'fit' ? tr('zoomFitted') : tr('zoomClickToFit');
    }

    function setZoom(value) {
        zoom = value;
        saveZoom(zoom);
        applySize();
    }

    root.querySelector('[data-action="zoom-in"]').addEventListener('click', () =>
        setZoom(ZOOM_STEPS.find(s => s > currentScale + 0.001) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]));
    root.querySelector('[data-action="zoom-out"]').addEventListener('click', () =>
        setZoom([...ZOOM_STEPS].reverse().find(s => s < currentScale - 0.001) ?? ZOOM_STEPS[0]));
    zoomLabel.addEventListener('click', () => setZoom('fit'));

    viewport.addEventListener('wheel', e => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        const steps = e.deltaY < 0 ? ZOOM_STEPS : [...ZOOM_STEPS].reverse();
        const next = steps.find(s => (e.deltaY < 0 ? s > currentScale + 0.001 : s < currentScale - 0.001));
        if (next) setZoom(next);
    }, { passive: false });

    function logSize() {
        if (!current) return;
        const size = selectedSize();
        emitGameEvent('window', size ? `Screen size: ${size.name} (${size.width}×${size.height})` : 'Screen size: fit panel', size ?? undefined);
    }

    const ADD_SIZE_VALUE = '__add-size__';

    function renderSizeOptions() {
        sizeSelect.replaceChildren(new Option(tr('fitPanel'), ''));
        for (const s of sizes) {
            const detail = `${s.width}×${s.height}`;
            sizeSelect.add(new Option(s.name === detail ? s.name : `${s.name} (${detail})`, s.name));
        }
        sizeSelect.add(new Option(tr('addSize'), ADD_SIZE_VALUE));
        sizeSelect.value = sizeChoice.name;
    }

    async function loadSizes() {
        try {
            const res = await fetch(SIZES_URL, { cache: 'no-cache' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const list = await res.json();
            if (!Array.isArray(list)) throw new Error('expected a list of { name, width, height }');
            sizes = list.filter(s => s && s.name && Number(s.width) > 0 && Number(s.height) > 0)
                .map(s => ({ name: String(s.name), width: Number(s.width), height: Number(s.height) }));
        } catch (err) {
            console.warn(`Could not load sizes.json: ${err.message}`);
            sizes = [];
        }
        if (!sizes.some(s => s.name === sizeChoice.name)) sizeChoice = { name: '', rotated: false };
        renderSizeOptions();
        applySize();
    }

    const sizeDialog = root.querySelector('.size-dialog');
    const sizeForm = sizeDialog.querySelector('form');
    const sizeError = sizeDialog.querySelector('.size-error');

    function setSizeError(text) {
        sizeError.textContent = text || '';
        sizeError.hidden = !text;
    }

    function openSizeDialog() {
        sizeForm.reset();
        setSizeError('');
        const size = selectedSize();
        sizeForm.elements.width.value = size ? size.width : Math.round(frame.offsetWidth) || '';
        sizeForm.elements.height.value = size ? size.height : Math.round(frame.offsetHeight) || '';
        sizeDialog.showModal();
        sizeForm.elements.width.select();
    }

    sizeDialog.querySelector('[data-action="size-cancel"]').addEventListener('click', () => sizeDialog.close());
    sizeForm.addEventListener('submit', async e => {
        e.preventDefault();
        const form = new FormData(sizeForm);
        const submit = sizeForm.querySelector('[type="submit"]');
        submit.disabled = true;
        setSizeError('');
        try {
            const res = await fetch(new URL('api/sizes', APP_BASE), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: form.get('name'), width: Number(form.get('width')), height: Number(form.get('height')) }),
            });
            if (res.headers.get('X-Audit-Sizes') !== '1') throw new Error(tr('noSizesApi'));
            const result = await res.json();
            if (!res.ok) throw new Error(result.error || `HTTP ${res.status}`);
            sizeDialog.close();
            sizeChoice = { name: result.name, rotated: false };
            saveSizeChoice(sizeChoice);
            await loadSizes();
            logSize();
        } catch (err) {
            setSizeError(err.message || String(err));
        } finally {
            submit.disabled = false;
        }
    });

    sizeSelect.addEventListener('change', () => {
        if (sizeSelect.value === ADD_SIZE_VALUE) {
            sizeSelect.value = sizeChoice.name;
            openSizeDialog();
            return;
        }
        sizeChoice = { name: sizeSelect.value, rotated: false };
        saveSizeChoice(sizeChoice);
        applySize();
        logSize();
    });
    rotateButton.addEventListener('click', () => {
        sizeChoice.rotated = !sizeChoice.rotated;
        saveSizeChoice(sizeChoice);
        applySize();
        logSize();
    });
    new ResizeObserver(applySize).observe(stage);
    loadSizes();

    const recentView = root.querySelector('.recent-view');
    const recentList = root.querySelector('.recent-list');
    const recentNote = root.querySelector('.recent-note');
    const clearRecentButton = root.querySelector('[data-action="clear-recent"]');
    let recent = loadRecent();

    function setRecentNote(text) {
        recentNote.textContent = text || '';
        recentNote.hidden = !text;
    }

    function renderRecent() {
        recentList.replaceChildren(...recent.map(item => {
            const li = document.createElement('li');
            li.className = 'recent-item';

            const open = document.createElement('button');
            open.type = 'button';
            open.className = 'recent-open';
            open.dataset.key = item.key;
            open.title = item.kind === 'link' ? tr('openLink', item.label) : tr('openStored', item.label);

            const icon = document.createElement('span');
            icon.className = 'recent-icon';
            icon.textContent = { folder: '📁', zip: '🗜️', link: '🔗' }[item.kind] || '📄';

            const text = document.createElement('span');
            text.className = 'recent-text';
            const name = document.createElement('span');
            name.className = 'recent-name';
            name.textContent = item.name;
            const detail = document.createElement('span');
            detail.className = 'recent-detail';
            detail.textContent = `${item.label} · ${timeAgo(item.time)}`;
            text.append(name, detail);

            open.append(icon, text);

            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'recent-remove';
            remove.dataset.removeKey = item.key;
            remove.title = tr('removeRecent');
            remove.textContent = '×';

            li.append(open, remove);
            return li;
        }));
        recentView.hidden = recent.length === 0;
    }

    function addRecent(item) {
        const unused = [];
        const old = recent.find(r => r.key === item.key);
        if (old?.base && old.base !== item.base) unused.push(old.base);
        recent = [{ ...item, time: Date.now() }, ...recent.filter(r => r.key !== item.key)];
        for (const r of recent.slice(MAX_RECENT)) if (r.base) unused.push(r.base);
        recent = recent.slice(0, MAX_RECENT);
        saveRecent(recent);
        renderRecent();
        deleteStoredBuilds(unused);
    }

    function removeRecent(key) {
        const item = recent.find(r => r.key === key);
        recent = recent.filter(r => r.key !== key);
        saveRecent(recent);
        renderRecent();
        if (item?.base && !(current && current.url.startsWith(item.base))) deleteStoredBuilds([item.base]);
    }

    async function openRecent(item) {
        setRecentNote('');
        if (item.kind === 'link') {
            loadUrl(item.label);
            return;
        }
        try { await storageReady; } catch (err) { setRecentNote(err.message || String(err)); return; }
        if (!(await isStored(item.url))) {
            removeRecent(item.key);
            setRecentNote(tr('noLongerStored', item.name, item.kind));
            return;
        }
        start({
            name: item.name,
            url: item.url,
            message: `Loading "${item.name}" from Recent (${item.label})`,
            data: { fileCount: item.fileCount, totalBytes: item.totalBytes, from: 'recent' },
        });
        addRecent(item);
    }

    translateElement(root, TEXT);
    renderRecent();

    recentList.addEventListener('click', e => {
        const remove = e.target.closest('[data-remove-key]');
        if (remove) return removeRecent(remove.dataset.removeKey);
        const open = e.target.closest('.recent-open');
        const item = open && recent.find(r => r.key === open.dataset.key);
        if (item) openRecent(item);
    });

    clearRecentButton.addEventListener('click', () => {
        const unused = recent.filter(r => r.base && !(current && current.url.startsWith(r.base))).map(r => r.base);
        recent = [];
        saveRecent(recent);
        setRecentNote('');
        renderRecent();
        deleteStoredBuilds(unused);
    });

    storageReady.then(() => keepOnlyStoredBuilds(recent.filter(r => r.base).map(r => r.base))).catch(() => {});

    async function load(filesPromise, fallbackName, source) {
        try {
            setStatus(tr('readingFiles'));
            const files = await filesPromise;
            const build = findBuild(files);

            setStatus(tr('preparingBuild'));
            const mode = await storageReady;
            const id = newBuildId();
            const baseUrl = new URL(`game/${id}/`, APP_BASE);
            if (mode === 'sw') {
                await writeToCache(build.files, baseUrl);
            } else {
                await uploadToServer(build.files, id, (done, total) => setStatus(tr('uploadingBuild', done, total)));
            }

            const name = (await readTitle(build)) || build.rootName || fallbackName || 'Game';
            const url = new URL(encodePath(build.entry), baseUrl).href;
            const totalBytes = build.files.reduce((sum, f) => sum + (f.data.size || 0), 0);
            start({
                name,
                url,
                message: `Loading "${name}" (${build.files.length} files)`,
                data: { entry: build.entry, fileCount: build.files.length, totalBytes },
            });
            const kind = source?.kind || 'folder';
            const label = source?.label || build.rootName || name;
            addRecent({ key: `${kind}:${label}`, kind, label, name, url, base: baseUrl.href, fileCount: build.files.length, totalBytes });
        } catch (err) {
            fail(err);
        }
    }

    async function loadUrl(raw) {
        const link = parseLink(raw);
        if (!link) return fail(new Error('That is not a valid link.'));
        if (!['http:', 'https:'].includes(link.protocol)) return fail(new Error('Only http:// and https:// links are supported.'));
        link.hash = '';
        const originalUrl = link.href;

        const query = link.search;
        link.search = '';
        let entry = '';
        const last = link.pathname.split('/').pop();
        if (last.includes('.')) {
            entry = last;
            link.pathname = link.pathname.slice(0, -last.length);
        } else if (!link.pathname.endsWith('/')) {
            link.pathname += '/';
        }
        const pageUrl = new URL(entry + query, link).href;

        setStatus(tr('connecting'));
        let reason = null;
        let html = '';
        try {
            await storageReady;
            const res = await fetch(new URL(`proxy?url=${encodeURIComponent(pageUrl)}`, APP_BASE));
            if (res.headers.get('X-Audit-Proxy') !== '1') {
                reason = 'this server has no /proxy. Start the tool with "npm start", or restart Vite so it picks up vite.config.mjs';
            } else if (!res.ok) {
                const isPlainText = (res.headers.get('Content-Type') || '').startsWith('text/plain');
                const detail = isPlainText ? ` ${(await res.text()).split('\n')[0].slice(0, 200)}` : '';
                reason = `the page could not be fetched (HTTP ${res.status}).${detail}`;
            } else {
                html = await res.text();
            }
        } catch (err) {
            reason = err.message || String(err);
        }

        const title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1].trim();
        const name = title || link.hostname;

        if (reason) {
            start({
                name,
                url: originalUrl,
                direct: true,
                message: `Opening ${originalUrl} directly`,
                data: { url: originalUrl },
            });
            emitGameEvent('error', `Can't read the events of this game: ${reason}`, { url: originalUrl, reason });
            addRecent({ key: `link:${originalUrl}`, kind: 'link', label: originalUrl, name });
            return;
        }

        start({
            name,
            url: new URL(`game/remote/${toBase64Url(link.href)}/${entry}${query}`, APP_BASE).href,
            message: `Loading "${name}" from ${pageUrl}`,
            data: { url: pageUrl },
        });
        addRecent({ key: `link:${originalUrl}`, kind: 'link', label: originalUrl, name });
    }

    const pauseBar = root.querySelector('.pause-bar');
    const pauseText = root.querySelector('.pause-text');
    const pauseBlocker = root.querySelector('.pause-blocker');
    let pausedState = null;

    function showPaused(state) {
        pausedState = state;
        pauseBar.hidden = pauseBlocker.hidden = !state;
        frozenSize = state ? { width: frame.offsetWidth, height: frame.offsetHeight } : null;
        if (!state) applySize();
        if (state) {
            pauseText.textContent = (state.message ? `${state.message} — ` : `${tr('gamePaused')} — `) +
                (state.tests.length ? tr('checkHighlighted') : tr('pressContinue'));
            pauseBar.querySelector('[data-action="continue"]').focus({ preventScroll: true });
        }
    }

    function onGamePaused(data) {
        const state = { tests: Array.isArray(data?.tests) ? data.tests : [], message: data?.message || '' };
        showPaused(state);
        emitGameEvent('lifecycle', `Paused by the game${state.message ? `: ${state.message}` : ''}`, state);
        emit('game:pause', state);
    }

    function continueGame(reason) {
        if (!pausedState) return;
        showPaused(null);
        try { frame.contentWindow.postMessage({ __auditControl: 'resume' }, '*'); } catch { /* frame gone */ }
        emitGameEvent('lifecycle', typeof reason === 'string' ? `Continued: ${reason}` : 'Continued');
        emit('game:resume');
    }

    function clearPause() {
        if (!pausedState) return;
        showPaused(null);
        emit('game:resume');
    }

    bus?.addEventListener('tests:checked', e => {
        if (!current || current.direct) return;
        try { frame.contentWindow.postMessage({ __auditControl: 'checked', ids: e.detail.ids }, '*'); } catch { /* frame gone */ }
    });

    root.querySelector('[data-action="continue"]').addEventListener('click', continueGame);
    bus?.addEventListener('game:request-resume', e => continueGame(e.detail?.reason));

    function start({ name, url, message, data, direct = false }) {
        clearPause();
        current = { name, url, direct, bridgeSeen: false };
        emit('game:load', { name, direct, ...data });
        emitGameEvent('lifecycle', message, data);

        frame.src = url;
        nameLabel.textContent = name;
        nameLabel.title = name;
        setStatus('');
        showDropZone(false);
        setRecentNote('');
        Object.values(buttons).forEach(b => (b.disabled = false));
    }

    function fail(err) {
        console.error(err);
        setStatus(err.message || String(err), true);
        showDropZone(true);
    }

    const urlForm = root.querySelector('.url-form');
    urlForm.addEventListener('submit', e => {
        e.preventDefault();
        const value = urlForm.querySelector('input').value;
        if (value.trim()) loadUrl(value);
    });

    function unload() {
        if (!current) return;
        clearPause();
        frame.src = 'about:blank';
        current = null;
        nameLabel.textContent = '';
        showDropZone(true);
        Object.values(buttons).forEach(b => (b.disabled = true));
        emit('game:unload');
    }

    function reloadGame(message = 'Reloading game') {
        if (!current) return;
        emitGameEvent('lifecycle', message);
        clearPause();

        current.bridgeSeen = false;
        frame.src = current.url;
    }
    buttons.reload.addEventListener('click', () => reloadGame());

    const gameDateInput = root.querySelector('.game-date');
    const pad = n => String(n).padStart(2, '0');
    try {
        const saved = Number(localStorage.getItem(GAME_DATE_STORAGE_KEY));
        if (saved) {
            const d = new Date(saved);
            gameDateInput.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        }
    } catch { /* storage unavailable */ }
    gameDateInput.classList.toggle('active', !!gameDateInput.value);
    gameDateInput.addEventListener('change', () => {
        const value = gameDateInput.value;
        let time = NaN;
        if (value) {
            const [y, m, d] = value.split('-').map(Number);
            const now = new Date();
            time = new Date(y, m - 1, d, now.getHours(), now.getMinutes(), now.getSeconds()).getTime();
        }
        try {
            if (Number.isFinite(time)) localStorage.setItem(GAME_DATE_STORAGE_KEY, String(time));
            else localStorage.removeItem(GAME_DATE_STORAGE_KEY);
        } catch { /* storage unavailable */ }
        gameDateInput.classList.toggle('active', Number.isFinite(time));
        reloadGame(Number.isFinite(time) ? `Game date set to ${value}, reloading game` : 'Game date reset, reloading game');
    });
    buttons.fullscreen.addEventListener('click', () => frame.requestFullscreen?.());
    buttons.newTab.addEventListener('click', () => {
        if (!current) return;
        window.open(current.url, '_blank', 'noopener');
        emitGameEvent('lifecycle', 'Opened game in a new tab', { url: current.url });
    });
    buttons.unload.addEventListener('click', unload);

    buttons.reset.addEventListener('click', () => {
        window.resetSave?.().then(() => {
            emit('game:reset-save');
            reloadGame('Save reset for today, reloading game');
        });
    });

    root.querySelector('[data-input="folder"]').addEventListener('change', e => {
        const input = e.target;
        const files = [...input.files].map(f => ({ path: f.webkitRelativePath || f.name, data: f }));
        input.value = '';
        if (files.length) load(Promise.resolve(files), undefined, { kind: 'folder', label: files[0].path.split('/')[0] });
    });
    root.querySelector('[data-input="zip"]').addEventListener('change', e => {
        const input = e.target;
        const file = input.files[0];
        input.value = '';
        if (file) load(unzip(file), file.name.replace(/\.zip$/i, ''), { kind: 'zip', label: file.name });
    });

    const isFileDrag = e => e.dataTransfer?.types.includes('Files');
    stage.addEventListener('dragenter', e => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        stage.classList.add('dragging');
    });
    stage.addEventListener('dragover', e => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
    });
    stage.addEventListener('dragleave', e => {
        if (!e.relatedTarget || !stage.contains(e.relatedTarget)) stage.classList.remove('dragging');
    });
    stage.addEventListener('drop', e => {
        e.preventDefault();
        stage.classList.remove('dragging');
        const { promise, name, source } = filesFromDataTransfer(e.dataTransfer);
        load(promise, name, source);
    });
    
    frame.addEventListener('load', () => {
        try {
            frame.contentWindow.addEventListener('dragenter', e => {
                if (isFileDrag(e)) stage.classList.add('dragging');
            });
        } catch {}
    });

    window.addEventListener('dragover', e => e.preventDefault());
    window.addEventListener('drop', e => e.preventDefault());

    frame.addEventListener('load', () => {
        const game = current;
        if (!game || game.direct || frame.src !== game.url) return;
        setTimeout(() => {
            if (current === game && !game.bridgeSeen) {
                emitGameEvent('error', 'Can\'t read the events of this game: the event bridge did not start in the page', { url: game.url });
            }
        }, 3000);
    });

    window.addEventListener('message', e => {
        if (!current || e.source !== frame.contentWindow) return;
        const msg = e.data;
        if (msg && msg.__auditBridge) {
            if (!current.bridgeSeen) {
                current.bridgeSeen = true;
                emit('tests:request-checked');
            }
            if (msg.type === 'stats') emit('game:stats', msg.data);
            else if (msg.type === 'pause') onGamePaused(msg.data);
            else if (msg.type === 'tests') emit('game:tests', msg.data);
            else if (msg.type === 'completetest') emit('game:completetest', msg.data);
            else if (msg.type === 'savesize') emit('game:savesize', msg.data);
            else emitGameEvent(msg.type, msg.name, msg.data, msg.level);
        } else {
            emitGameEvent('postMessage', summarize(msg), msg);
        }
    });

    onSettingsChange(() => {
        translateElement(root, TEXT);
        renderRecent();
        renderSizeOptions();
        applySize();
        if (pausedState) {
            pauseText.textContent = (pausedState.message ? `${pausedState.message} — ` : `${tr('gamePaused')} — `) +
                (pausedState.tests.length ? tr('checkHighlighted') : tr('pressContinue'));
        }
    });

    return root;
}

async function prepareStorage() {
    if (location.protocol === 'file:') throw new Error(tr('openedAsFile'));

    // Browsers only allow service workers on https and localhost.
    if (window.isSecureContext && 'serviceWorker' in navigator && 'caches' in window) {
        try {
            await navigator.serviceWorker.register(new URL('sw.js', APP_BASE), { scope: APP_BASE.pathname });
            await navigator.serviceWorker.ready;
            return (storageMode = 'sw');
        } catch (err) {
            console.warn('Audit Tool: service worker unavailable, trying the server instead', err);
        }
    }

    let hasServer = false;
    try {
        hasServer = (await fetch(new URL('api/builds', APP_BASE))).headers.get('X-Audit-Builds') === '1';
    } catch { /* no server */ }
    if (!hasServer) throw new Error(tr('needsServer'));
    return (storageMode = 'server');
}

function newBuildId() {
    return [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function uploadToServer(files, id, onProgress) {
    const queue = [...files];
    let done = 0;
    onProgress(done, files.length);

    async function worker() {
        while (queue.length) {
            const { path, data } = queue.shift();
            const body = /\.html?$/i.test(path) ? injectBridge(await data.text()) : data;
            const res = await fetch(new URL(`api/builds/${id}/${encodePath(path)}`, APP_BASE), { method: 'PUT', body });
            if (!res.ok) {
                let reason = '';
                try { reason = (await res.json()).error; } catch { /* not json */ }
                throw new Error(reason || `Uploading ${path} failed (HTTP ${res.status})`);
            }
            onProgress(++done, files.length);
        }
    }

    try {
        await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, files.length) }, worker));
    } catch (err) {
        queue.length = 0;
        deleteServerBuild(id);
        throw err;
    }
}

function deleteServerBuild(id) {
    return fetch(new URL(`api/builds/${id}`, APP_BASE), { method: 'DELETE' }).catch(() => {});
}

async function isStored(url) {
    try {
        if (storageMode === 'server') return (await fetch(url, { method: 'HEAD', cache: 'no-store' })).ok;
        return !!(await (await caches.open(CACHE_NAME)).match(url));
    } catch {
        return false;
    }
}

async function writeToCache(files, baseUrl) {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(files.map(async ({ path, data }) => {
        let body = data;
        if (/\.html?$/i.test(path)) body = injectBridge(await data.text());
        const response = new Response(body, {
            headers: { 'Content-Type': mimeType(path), 'Cache-Control': 'no-store' },
        });
        await cache.put(new URL(encodePath(path), baseUrl).href, response);
    }));
}

function injectBridge(html) {
    const tag = `<script src="${BRIDGE_URL}"></script>`;
    const head = html.match(/<head[^>]*>/i);
    if (head) return html.replace(head[0], head[0] + tag);
    return tag + html;
}

function findBuild(rawFiles) {
    const files = rawFiles
        .map(f => ({ path: normalizePath(f.path), data: f.data }))
        .filter(f => f.path && !f.path.startsWith('__MACOSX/') && !/(^|\/)\.DS_Store$/.test(f.path));

    if (!files.length) throw new Error('No files found in the drop.');

    const dirOf = p => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
    const depth = p => p.split('/').length;
    const htmlPages = files.filter(f => /\.html?$/i.test(f.path));
    const hasPageIn = dir => htmlPages.some(f => dirOf(f.path) === dir);
    const shallowest = list => list.sort((a, b) => depth(a.path) - depth(b.path))[0];

    const anchor =
        shallowest(files.filter(f => /(^|\/)dmloader\.js$/i.test(f.path) && hasPageIn(dirOf(f.path)))) ||
        shallowest(htmlPages.filter(f => /(^|\/)index\.html?$/i.test(f.path))) ||
        shallowest(htmlPages);
    if (!anchor) throw new Error('No HTML page found in the drop. Drop the folder (or .zip) that contains the game\'s index.html.');

    const rootDir = dirOf(anchor.path);
    const buildFiles = files
        .filter(f => f.path.startsWith(rootDir))
        .map(f => ({ path: f.path.slice(rootDir.length), data: f.data }));

    const entry =
        buildFiles.find(f => /^index\.html?$/i.test(f.path))?.path ||
        buildFiles.find(f => /^[^/]+\.html?$/i.test(f.path))?.path;

    const rootName = rootDir.replace(/\/$/, '').split('/').pop() || '';
    return { files: buildFiles, entry, rootName };
}

async function readTitle(build) {
    const html = await build.files.find(f => f.path === build.entry).data.text();
    const title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1].trim();
    return title || '';
}

function normalizePath(p) {
    return p.replace(/\\/g, '/').replace(/^(\.\/|\/)+/, '');
}

function loadSizeChoice() {
    try {
        const saved = JSON.parse(localStorage.getItem(SIZE_STORAGE_KEY));
        if (saved && typeof saved.name === 'string') return { name: saved.name, rotated: !!saved.rotated };
    } catch { /* storage unavailable */ }
    return { name: '', rotated: false };
}

function loadRecent() {
    try {
        const saved = JSON.parse(localStorage.getItem(RECENT_STORAGE_KEY));
        if (Array.isArray(saved)) return saved.filter(item => item && item.key && item.kind);
    } catch { /* storage unavailable */ }
    return [];
}

function saveRecent(list) {
    try {
        localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(list));
    } catch { /* storage unavailable */ }
}

async function deleteStoredBuilds(bases) {
    if (!bases.length) return;
    if (storageMode === 'server') {
        // The server also removes builds by itself after a day.
        for (const base of bases) {
            const id = base.match(/\/game\/([a-f0-9]{32})\/$/)?.[1];
            if (id && base.startsWith(APP_BASE.href)) deleteServerBuild(id);
        }
        return;
    }
    if (!('caches' in window)) return;
    try {
        const cache = await caches.open(CACHE_NAME);
        for (const request of await cache.keys()) {
            if (bases.some(base => request.url.startsWith(base))) await cache.delete(request);
        }
    } catch { /* cache unavailable */ }
}

async function keepOnlyStoredBuilds(bases) {
    if (storageMode !== 'sw') return;
    try {
        const cache = await caches.open(CACHE_NAME);
        for (const request of await cache.keys()) {
            if (!bases.some(base => request.url.startsWith(base))) await cache.delete(request);
        }
    } catch { /* cache unavailable */ }
}

function timeAgo(time) {
    const minutes = Math.round((Date.now() - time) / 60000);
    if (minutes < 1) return tr('justNow');
    if (minutes < 60) return tr('minutesAgo', minutes);
    const hours = Math.round(minutes / 60);
    if (hours < 24) return tr('hoursAgo', hours);
    return new Date(time).toLocaleString(getSettings().language);
}

function loadZoom() {
    try {
        const saved = JSON.parse(localStorage.getItem(ZOOM_STORAGE_KEY));
        if (saved === 'fit' || (typeof saved === 'number' && saved > 0)) return saved;
    } catch { /* storage unavailable */ }
    return 'fit';
}

function saveZoom(zoom) {
    try {
        localStorage.setItem(ZOOM_STORAGE_KEY, JSON.stringify(zoom));
    } catch { /* storage unavailable */ }
}

function saveSizeChoice(choice) {
    try {
        localStorage.setItem(SIZE_STORAGE_KEY, JSON.stringify(choice));
    } catch { /* storage unavailable */ }
}

function parseLink(raw) {
    const text = raw.trim();
    if (!text) return null;
    const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
    if (hasScheme) {
        try { return new URL(text); } catch { return null; }
    }
    try {
        const host = new URL('http://' + text).hostname;
        return new URL((isLocalHost(host) ? 'http://' : 'https://') + text);
    } catch {
        return null;
    }
}

function isLocalHost(host) {
    return host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') ||
        host === '[::1]' || host === '0.0.0.0' ||
        /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}

function toBase64Url(text) {
    const bytes = new TextEncoder().encode(text);
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodePath(p) {
    return p.split('/').map(encodeURIComponent).join('/');
}

function mimeType(path) {
    const ext = path.split('.').pop().toLowerCase();
    return MIME_TYPES[ext] || 'application/octet-stream';
}

function filesFromDataTransfer(dt) {
    const entries = [...dt.items]
        .filter(item => item.kind === 'file')
        .map(item => item.webkitGetAsEntry?.())
        .filter(Boolean);
    const plainFiles = [...dt.files];

    if (plainFiles.length === 1 && /\.zip$/i.test(plainFiles[0].name) && !entries[0]?.isDirectory) {
        return {
            promise: unzip(plainFiles[0]),
            name: plainFiles[0].name.replace(/\.zip$/i, ''),
            source: { kind: 'zip', label: plainFiles[0].name },
        };
    }

    if (entries.length) {
        const name = entries.length === 1 && entries[0].isDirectory ? entries[0].name : undefined;
        const promise = Promise.all(entries.map(entry => walkEntry(entry, ''))).then(r => r.flat());
        return { promise, name, source: { kind: 'folder', label: entries.map(entry => entry.name).join(', ') } };
    }

    return {
        promise: Promise.resolve(plainFiles.map(f => ({ path: f.name, data: f }))),
        name: undefined,
        source: { kind: 'folder', label: 'Dropped files' },
    };
}

async function walkEntry(entry, prefix) {
    if (entry.isFile) {
        const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
        return [{ path: prefix + entry.name, data: file }];
    }
    const reader = entry.createReader();
    const children = [];
    for (;;) {
        const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
        if (!batch.length) break;
        children.push(...batch);
    }
    const nested = await Promise.all(children.map(c => walkEntry(c, prefix + entry.name + '/')));
    return nested.flat();
}

async function unzip(file) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const view = new DataView(buf.buffer);
    const decoder = new TextDecoder();

    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
        if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error(`"${file.name}" is not a valid zip file.`);

    const count = view.getUint16(eocd + 10, true);
    let p = view.getUint32(eocd + 16, true);
    const files = [];

    for (let n = 0; n < count; n++) {
        if (view.getUint32(p, true) !== 0x02014b50) throw new Error('Zip file is corrupt or uses an unsupported format (zip64).');
        const method = view.getUint16(p + 10, true);
        const compressedSize = view.getUint32(p + 20, true);
        const nameLength = view.getUint16(p + 28, true);
        const extraLength = view.getUint16(p + 30, true);
        const commentLength = view.getUint16(p + 32, true);
        const localOffset = view.getUint32(p + 42, true);
        const name = decoder.decode(buf.subarray(p + 46, p + 46 + nameLength));
        p += 46 + nameLength + extraLength + commentLength;

        if (name.endsWith('/')) continue;

        const localNameLength = view.getUint16(localOffset + 26, true);
        const localExtraLength = view.getUint16(localOffset + 28, true);
        const start = localOffset + 30 + localNameLength + localExtraLength;
        const raw = buf.subarray(start, start + compressedSize);

        let data;
        if (method === 0) {
            data = new Blob([raw]);
        } else if (method === 8) {
            const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
            data = await new Response(stream).blob();
        } else {
            throw new Error(`Unsupported zip compression (method ${method}) for "${name}".`);
        }
        files.push({ path: name, data });
    }
    return files;
}

function summarize(value) {
    if (typeof value === 'string') return value.length > 120 ? value.slice(0, 117) + '…' : value;
    if (value && typeof value === 'object') {
        const key = value.type ?? value.event ?? value.name ?? value.action ?? value.method;
        if (key !== undefined) return String(key);
        try { return summarize(JSON.stringify(value)); } catch { /* fall through */ }
    }
    return String(value);
}