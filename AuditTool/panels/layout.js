import { getSettings, onSettingsChange } from './settings.js';

const STORAGE_KEY = 'audit-tool:layout';
const PAD = 8;
const GAP = 8;
const MIN_WIDTH = 160;
const MIN_HEIGHT = 80;
const DRAG_THRESHOLD = 5;

const DEFAULT_LAYOUT = {
    columns: [
        { size: 15, panels: [{ id: 'tests', size: 1 }] },
        { size: 65, panels: [{ id: 'game', size: 4 }, { id: 'stats', size: 1 }] },
        { size: 20, panels: [{ id: 'log', size: 1 }] },
    ],
    hidden: [],
};

const TEXT = {
    en: {
        panels: 'Panels',
        tests: 'Tests',
        game: 'Game',
        stats: 'Stats',
        log: 'Event log',
        hide: 'Hide panel',
        toggle: 'Show or hide this panel',
        move: 'Drag the header to move this panel',
        reset: 'Reset layout',
        allHidden: 'All panels are hidden. Use the panel buttons at the top to show them again.',
    },
    nl: {
        panels: 'Panelen',
        tests: 'Tests',
        game: 'Game',
        stats: 'Statistieken',
        log: 'Eventlog',
        hide: 'Paneel verbergen',
        toggle: 'Dit paneel tonen of verbergen',
        move: 'Sleep de kop om dit paneel te verplaatsen',
        reset: 'Indeling herstellen',
        allHidden: 'Alle panelen zijn verborgen. Gebruik de paneelknoppen bovenaan om ze weer te tonen.',
    },
};

export function createLayout(container, panels) {
    const ids = Object.keys(panels);
    let layout = load(ids);
    let rects = {};
    let splitters = [];

    container.classList.add('layout-root');

    const dropIndicator = document.createElement('div');
    dropIndicator.className = 'layout-drop';
    dropIndicator.hidden = true;

    const emptyMessage = document.createElement('div');
    emptyMessage.className = 'layout-empty';
    emptyMessage.hidden = true;

    container.append(dropIndicator, emptyMessage);

    const toolbar = document.createElement('div');
    toolbar.className = 'layout-toolbar';
    const toolbarLabel = document.createElement('span');
    toolbarLabel.className = 'layout-label';
    toolbar.append(toolbarLabel);

    const toggleButtons = {};

    for (const id of ids) {
        const panel = panels[id];
        panel.dataset.panelId = id;

        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'btn layout-toggle';
        toggle.addEventListener('click', () => setHidden(id, !layout.hidden.includes(id)));
        toolbar.append(toggle);
        toggleButtons[id] = toggle;

        const header = panel.querySelector('.panel-header');
        if (!header) continue;
        header.classList.add('layout-handle');
        header.addEventListener('pointerdown', e => startMove(e, id));
    }

    const resetButton = document.createElement('button');
    resetButton.type = 'button';
    resetButton.className = 'btn layout-reset';
    resetButton.textContent = '↺';
    resetButton.addEventListener('click', () => {
        layout = structuredClone(DEFAULT_LAYOUT);
        save();
        render();
    });
    toolbar.append(resetButton);

    function translate() {
        const dict = TEXT[getSettings().language] || TEXT.en;
        toolbarLabel.textContent = dict.panels;
        resetButton.title = dict.reset;
        emptyMessage.textContent = dict.allHidden;
        for (const id of ids) {
            toggleButtons[id].textContent = dict[id] || id;
            toggleButtons[id].title = dict.toggle;
        }
    }

    function setHidden(id, hidden) {
        layout.hidden = layout.hidden.filter(h => h !== id);
        if (hidden) layout.hidden.push(id);
        save();
        render();
    }

    function visibleColumns() {
        return layout.columns
            .map(col => ({ col, panels: col.panels.filter(p => !layout.hidden.includes(p.id)) }))
            .filter(c => c.panels.length);
    }

    function render() {
        const width = container.clientWidth - PAD * 2;
        const height = container.clientHeight - PAD * 2;
        const columns = visibleColumns();

        splitters.forEach(s => s.remove());
        splitters = [];
        rects = {};

        for (const id of ids) {
            const hidden = layout.hidden.includes(id);
            panels[id].style.display = hidden ? 'none' : '';
            toggleButtons[id].classList.toggle('active', !hidden);
            toggleButtons[id].setAttribute('aria-pressed', String(!hidden));
        }

        const colSum = sum(columns.map(c => c.col.size));
        const freeWidth = Math.max(0, width - GAP * (columns.length - 1));
        let x = PAD;
        columns.forEach((c, ci) => {
            const w = (freeWidth * c.col.size) / colSum;
            const rowSum = sum(c.panels.map(p => p.size));
            const freeHeight = Math.max(0, height - GAP * (c.panels.length - 1));
            let y = PAD;
            c.panels.forEach((p, pi) => {
                const h = (freeHeight * p.size) / rowSum;
                place(panels[p.id], x, y, w, h);
                rects[p.id] = { left: x, top: y, width: w, height: h };
                if (pi < c.panels.length - 1) {
                    addSplitter('row', x, y + h, w, GAP, p, c.panels[pi + 1], freeHeight / rowSum);
                }
                y += h + GAP;
            });
            if (ci < columns.length - 1) {
                addSplitter('col', x + w, PAD, GAP, height, c.col, columns[ci + 1].col, freeWidth / colSum);
            }
            x += w + GAP;
        });

        emptyMessage.hidden = columns.length > 0;
    }

    function place(el, left, top, width, height) {
        el.style.left = `${Math.round(left)}px`;
        el.style.top = `${Math.round(top)}px`;
        el.style.width = `${Math.round(width)}px`;
        el.style.height = `${Math.round(height)}px`;
    }

    function addSplitter(direction, left, top, width, height, a, b, pxPerWeight) {
        const splitter = document.createElement('div');
        splitter.className = `layout-splitter ${direction}`;
        place(splitter, left, top, width, height);
        splitter.addEventListener('pointerdown', e => {
            if (e.button !== 0) return;
            e.preventDefault();
            const start = direction === 'col' ? e.clientX : e.clientY;
            const aStart = a.size;
            const total = a.size + b.size;
            const minWeight = Math.min((direction === 'col' ? MIN_WIDTH : MIN_HEIGHT) / pxPerWeight, total / 2);
            beginGesture(`layout-cursor-${direction}`, {
                move(ev) {
                    const pos = direction === 'col' ? ev.clientX : ev.clientY;
                    a.size = clamp(aStart + (pos - start) / pxPerWeight, minWeight, total - minWeight);
                    b.size = total - a.size;
                    render();
                },
                end() {
                    save();
                },
            });
        });
        container.append(splitter);
        splitters.push(splitter);
    }

    function startMove(e, id) {
        if (e.button !== 0) return;
        if (e.target.closest('button, input, select, textarea, a, label, summary')) return;
        const startX = e.clientX;
        const startY = e.clientY;
        let active = false;
        let drop = null;

        beginGesture(null, {
            move(ev) {
                if (!active) {
                    if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return;
                    active = true;
                    document.body.classList.add('layout-cursor-move');
                    panels[id].classList.add('layout-dragged');
                }
                drop = findDrop(ev.clientX, ev.clientY, id);
                showDropIndicator(drop);
            },
            end(cancelled) {
                panels[id].classList.remove('layout-dragged');
                document.body.classList.remove('layout-cursor-move');
                dropIndicator.hidden = true;
                if (active && drop && !cancelled) movePanel(id, drop);
            },
        });
    }

    function beginGesture(cursorClass, { move, end }) {
        container.classList.add('layout-busy');
        if (cursorClass) document.body.classList.add(cursorClass);
        const finish = cancelled => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onCancel);
            window.removeEventListener('keydown', onKey);
            container.classList.remove('layout-busy');
            if (cursorClass) document.body.classList.remove(cursorClass);
            end(cancelled);
        };
        const onUp = () => finish(false);
        const onCancel = () => finish(true);
        const onKey = ev => {
            if (ev.key === 'Escape') finish(true);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onCancel);
        window.addEventListener('keydown', onKey);
    }

    function findDrop(clientX, clientY, draggedId) {
        const box = container.getBoundingClientRect();
        const x = clientX - box.left;
        const y = clientY - box.top;
        for (const [target, r] of Object.entries(rects)) {
            if (target === draggedId) continue;
            if (x < r.left || x > r.left + r.width || y < r.top || y > r.top + r.height) continue;
            const rx = (x - r.left) / r.width;
            const ry = (y - r.top) / r.height;
            let zone;
            if (rx < 0.25) zone = 'left';
            else if (rx > 0.75) zone = 'right';
            else zone = ry < 0.5 ? 'top' : 'bottom';
            return { target, zone };
        }
        return null;
    }

    function showDropIndicator(drop) {
        if (!drop) {
            dropIndicator.hidden = true;
            return;
        }
        const r = rects[drop.target];
        const halfW = r.width / 2;
        const halfH = r.height / 2;
        const zones = {
            left: [r.left, r.top, halfW, r.height],
            right: [r.left + halfW, r.top, halfW, r.height],
            top: [r.left, r.top, r.width, halfH],
            bottom: [r.left, r.top + halfH, r.width, halfH],
        };
        place(dropIndicator, ...zones[drop.zone]);
        dropIndicator.hidden = false;
    }

    function locate(id) {
        for (const col of layout.columns) {
            const index = col.panels.findIndex(p => p.id === id);
            if (index !== -1) return { col, index };
        }
        return null;
    }

    function movePanel(id, { target, zone }) {
        const source = locate(id);
        const [entry] = source.col.panels.splice(source.index, 1);
        if (!source.col.panels.length) layout.columns.splice(layout.columns.indexOf(source.col), 1);

        const dest = locate(target);
        const targetEntry = dest.col.panels[dest.index];
        if (zone === 'top' || zone === 'bottom') {
            targetEntry.size /= 2;
            entry.size = targetEntry.size;
            dest.col.panels.splice(dest.index + (zone === 'bottom' ? 1 : 0), 0, entry);
        } else {
            dest.col.size /= 2;
            entry.size = 1;
            const colIndex = layout.columns.indexOf(dest.col) + (zone === 'right' ? 1 : 0);
            layout.columns.splice(colIndex, 0, { size: dest.col.size, panels: [entry] });
        }
        save();
        render();
    }

    function save() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
        } catch {
            /* storage unavailable */
        }
    }

    new ResizeObserver(render).observe(container);
    onSettingsChange(translate);
    translate();
    render();

    return { toolbar };
}

function load(ids) {
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
        if (isValidLayout(saved, ids)) {
            saved.hidden = saved.hidden.filter(id => ids.includes(id));
            return saved;
        }
    } catch {
        /* storage unavailable */
    }
    return structuredClone(DEFAULT_LAYOUT);
}

function isValidLayout(layout, ids) {
    if (!layout || !Array.isArray(layout.columns) || !Array.isArray(layout.hidden)) return false;
    const found = [];
    for (const col of layout.columns) {
        if (!col || !isPositive(col.size) || !Array.isArray(col.panels) || !col.panels.length) return false;
        for (const p of col.panels) {
            if (!p || !isPositive(p.size) || !ids.includes(p.id) || found.includes(p.id)) return false;
            found.push(p.id);
        }
    }
    return found.length === ids.length;
}

function isPositive(n) {
    return Number.isFinite(n) && n > 0;
}

function sum(values) {
    return values.reduce((a, b) => a + b, 0) || 1;
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}
