import { getSettings, onSettingsChange, translateElement } from './settings.js';

const HISTORY = 60;

const TEXT = {
    en: {
        title: 'Stats',
        reset: 'Reset',
        fps: 'FPS',
        frameTime: 'Frame time',
        jsHeap: 'JS heap',
        wasm: 'WASM memory',
        buildSize: 'Build size',
        downloaded: 'Downloaded',
        loadTime: 'Load time',
        saveSize: 'Save size',
        noGame: 'No game loaded',
        noBridge: 'Stats need the event bridge, which this game does not have',
        waiting: 'Waiting for the game…',
        paused: 'paused',
        hidden: 'tab hidden',
        minAvg: (min, avg) => `min ${min} · avg ${avg}`,
        worst: ms => `worst ${ms} ms`,
        peak: value => `peak ${value}`,
        ofLimit: value => `of ${value} limit`,
        chromeOnly: 'Chrome / Edge only',
        none: 'not used',
        cssSize: (w, h, dpr) => `shown ${w}×${h} @ ${dpr}x`,
        files: n => `${n} files`,
        hosted: 'hosted build',
        requests: n => `${n} requests`,
        engine: ms => `engine ${ms}`,
    },
    nl: {
        title: 'Statistieken',
        reset: 'Reset',
        fps: 'FPS',
        frameTime: 'Frametijd',
        jsHeap: 'JS-heap',
        wasm: 'WASM-geheugen',
        buildSize: 'Buildgrootte',
        downloaded: 'Gedownload',
        loadTime: 'Laadtijd',
        saveSize: 'Savegrootte',
        noGame: 'Geen game geladen',
        noBridge: 'Statistieken hebben de eventbridge nodig, die deze game niet heeft',
        waiting: 'Wachten op de game…',
        paused: 'gepauzeerd',
        hidden: 'tabblad verborgen',
        minAvg: (min, avg) => `min ${min} · gem ${avg}`,
        worst: ms => `slechtste ${ms} ms`,
        peak: value => `piek ${value}`,
        ofLimit: value => `van ${value} limiet`,
        chromeOnly: 'alleen Chrome / Edge',
        none: 'niet gebruikt',
        cssSize: (w, h, dpr) => `getoond ${w}×${h} @ ${dpr}x`,
        files: n => `${n} bestanden`,
        hosted: 'gehoste build',
        requests: n => `${n} verzoeken`,
        engine: ms => `engine ${ms}`,
    },
};

function tr(key, ...args) {
    const value = (TEXT[getSettings().language] || TEXT.en)[key] ?? TEXT.en[key];
    return typeof value === 'function' ? value(...args) : value;
}

const TILES = ['fps', 'frameTime', 'jsHeap', 'wasm', 'buildSize', 'downloaded', 'loadTime', 'saveSize'];
const SPARKLINES = ['fps', 'jsHeap', 'wasm'];

export function createStatsPanel({ bus } = {}) {
    const root = document.createElement('section');
    root.className = 'panel stats-panel';
    root.innerHTML = `
        <header class="panel-header">
            <h2 class="panel-title" data-i18n="title"></h2>
            <span class="stats-status"></span>
            <span class="spacer"></span>
            <button class="btn" type="button" data-action="reset" data-i18n="reset"></button>
        </header>
        <div class="stats-grid">
            ${TILES.map(key => `
                <div class="stat" data-stat="${key}">
                    <span class="stat-label" data-i18n="${key}"></span>
                    <span class="stat-value">—</span>
                    <span class="stat-sub"></span>
                    ${SPARKLINES.includes(key) ? '<svg class="stat-spark" viewBox="0 0 60 20" preserveAspectRatio="none"><polyline vector-effect="non-scaling-stroke"/></svg>' : ''}
                </div>`).join('')}
        </div>
    `;

    const statusLabel = root.querySelector('.stats-status');
    const tiles = Object.fromEntries(TILES.map(key => {
        const el = root.querySelector(`[data-stat="${key}"]`);
        return [key, {
            el,
            value: el.querySelector('.stat-value'),
            sub: el.querySelector('.stat-sub'),
            line: el.querySelector('polyline'),
        }];
    }));

    let game = null;
    let last = null;
    let saveSize = null;
    let session = newSession();

    function newSession() {
        return { fpsMin: Infinity, fpsSum: 0, fpsCount: 0, worstFrame: 0, heapPeak: 0, wasmPeak: 0, history: { fps: [], jsHeap: [], wasm: [] } };
    }

    function set(key, value, sub = '', level = '') {
        const tile = tiles[key];
        tile.value.textContent = value;
        tile.sub.textContent = sub;
        if (level) tile.el.dataset.level = level;
        else delete tile.el.dataset.level;
    }

    function spark(key, values, max) {
        const line = tiles[key].line;
        if (!line) return;
        const top = max ?? Math.max(...values, 1);
        const offset = HISTORY - values.length;
        line.setAttribute('points', values
            .map((v, i) => `${offset + i},${(20 - (Math.min(v, top) / top) * 19 - 0.5).toFixed(2)}`)
            .join(' '));
    }

    function render() {
        if (!game) {
            statusLabel.textContent = tr('noGame');
            TILES.forEach(key => set(key, '—'));
            TILES.forEach(key => spark(key, []));
            return;
        }

        set('buildSize', game.totalBytes ? formatBytes(game.totalBytes) : '—',
            game.fileCount ? tr('files', game.fileCount) : (game.totalBytes ? '' : tr('hosted')));
        set('saveSize', saveSize != null ? formatBytes(saveSize) : '—');

        if (game.direct) {
            statusLabel.textContent = tr('noBridge');
            ['fps', 'frameTime', 'jsHeap', 'wasm', 'downloaded', 'loadTime'].forEach(key => set(key, '—'));
            return;
        }
        if (!last) {
            statusLabel.textContent = tr('waiting');
            ['fps', 'frameTime', 'jsHeap', 'wasm', 'downloaded', 'loadTime'].forEach(key => set(key, '—'));
            return;
        }

        const s = last;
        const idle = s.paused || s.hidden;
        statusLabel.textContent = s.paused ? tr('paused') : s.hidden ? tr('hidden') : '';

        const fps = Math.round(s.fps);
        const fpsLevel = idle ? '' : fps >= 55 ? 'ok' : fps >= 30 ? 'warn' : 'err';
        const avg = session.fpsCount ? Math.round(session.fpsSum / session.fpsCount) : '—';
        const min = Number.isFinite(session.fpsMin) ? Math.round(session.fpsMin) : '—';
        set('fps', idle ? '—' : String(fps), tr('minAvg', min, avg), fpsLevel);
        spark('fps', session.history.fps, 60);

        const frameMs = s.fps > 0 ? 1000 / s.fps : null;
        const worstLevel = session.worstFrame > 100 ? 'err' : session.worstFrame > 50 ? 'warn' : '';
        set('frameTime', idle || !frameMs ? '—' : `${frameMs.toFixed(1)} ms`,
            session.worstFrame ? tr('worst', session.worstFrame.toFixed(1)) : '', worstLevel);

        if (s.heap) {
            const ratio = s.heap.used / s.heap.limit;
            set('jsHeap', formatBytes(s.heap.used), `${tr('peak', formatBytes(session.heapPeak))} · ${tr('ofLimit', formatBytes(s.heap.limit))}`,
                ratio > 0.8 ? 'err' : ratio > 0.5 ? 'warn' : '');
        } else {
            set('jsHeap', 'n/a', tr('chromeOnly'));
        }
        spark('jsHeap', session.history.jsHeap);

        if (s.wasm != null) set('wasm', formatBytes(s.wasm), tr('peak', formatBytes(session.wasmPeak)));
        else set('wasm', '—', tr('none'));
        spark('wasm', session.history.wasm);

        set('downloaded', formatBytes(s.loaded?.bytes || 0), tr('requests', s.loaded?.count || 0));

        set('loadTime', s.loadMs != null ? formatMs(s.loadMs) : '—',
            s.engineMs != null ? tr('engine', formatMs(s.engineMs)) : '');
    }

    function onStats(s) {
        if (!game || !s) return;
        last = s;
        const idle = s.paused || s.hidden;
        if (!idle && s.fps > 0) {
            session.fpsMin = Math.min(session.fpsMin, s.fps);
            session.fpsSum += s.fps;
            session.fpsCount++;
            session.worstFrame = Math.max(session.worstFrame, s.worstFrameMs || 0);
        }
        if (s.heap) session.heapPeak = Math.max(session.heapPeak, s.heap.used);
        if (s.wasm != null) session.wasmPeak = Math.max(session.wasmPeak, s.wasm);
        push(session.history.fps, idle ? 0 : s.fps);
        push(session.history.jsHeap, s.heap ? s.heap.used : 0);
        push(session.history.wasm, s.wasm ?? 0);
        render();
    }

    bus?.addEventListener('game:load', e => {
        game = { ...e.detail };
        last = null;
        saveSize = null;
        session = newSession();
        render();
    });
    bus?.addEventListener('game:unload', () => {
        game = null;
        last = null;
        saveSize = null;
        session = newSession();
        render();
    });
    bus?.addEventListener('game:stats', e => onStats(e.detail));
    bus?.addEventListener('game:savesize', e => {
        saveSize = Number(e.detail);
        render();
    });

    root.querySelector('[data-action="reset"]').addEventListener('click', () => {
        session = newSession();
        render();
    });

    translateElement(root, TEXT);
    onSettingsChange(settings => {
        translateElement(root, TEXT, settings.language);
        render();
    });

    render();
    return root;
}

function push(list, value) {
    list.push(value);
    if (list.length > HISTORY) list.shift();
}

function formatBytes(bytes) {
    if (!Number.isFinite(bytes)) return '—';
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }
    return `${unit === 0 ? value : value.toFixed(value < 10 ? 2 : 1)} ${units[unit]}`;
}

function formatMs(ms) {
    return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`;
}
