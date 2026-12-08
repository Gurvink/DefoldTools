import { onSettingsChange, translateElement } from './settings.js';

const MAX_ENTRIES = 5000;

const TEXT = {
    en: {
        title: 'Event log',
        follow: 'Follow',
        followTitle: 'Keep scrolled to newest event',
        clear: 'Clear',
        filter: 'Filter events…',
        empty: 'No events yet. Drop a game into the game panel.',
        filterTitle: 'Click to show/hide. Double-click or Alt+click to show only this type.',
    },
    nl: {
        title: 'Eventlog',
        follow: 'Volgen',
        followTitle: 'Blijf naar het nieuwste event scrollen',
        clear: 'Wissen',
        filter: 'Events filteren…',
        empty: 'Nog geen events. Zet een game in het gamepaneel.',
        filterTitle: 'Klik om te tonen/verbergen. Dubbelklik of Alt+klik om alleen dit type te tonen.',
    },
};

const TYPES = ['custom', 'lifecycle', 'console', 'warn', 'error', 'network', 'Defold', 'answers'];

export function createEventLogPanel({ bus, clearOnLoad = true } = {}) {
    const entries = [];
    const enabledTypes = new Set(TYPES);
    let search = '';
    let autoScroll = true;
    let startTime = performance.now();

    const root = document.createElement('section');
    root.className = 'panel event-log-panel';
    root.innerHTML = `
        <header class="panel-header">
            <h2 class="panel-title" data-i18n="title"></h2>
            <span class="log-count"></span>
            <span class="spacer"></span>
            <button class="btn active" data-action="autoscroll" data-i18n="follow" data-i18n-title="followTitle"></button>
            <button class="btn" data-action="clear" data-i18n="clear"></button>
        </header>
        <div class="log-toolbar">
            <div class="row"><input class="input" type="search" data-i18n-placeholder="filter"></div>
            <div class="log-filters"></div>
        </div>
        <div class="panel-body">
            <div class="log-list"></div>
            <div class="log-empty" data-i18n="empty"></div>
        </div>
    `;

    const body = root.querySelector('.panel-body');
    const list = root.querySelector('.log-list');
    const empty = root.querySelector('.log-empty');
    const count = root.querySelector('.log-count');
    const filters = root.querySelector('.log-filters');
    const followButton = root.querySelector('[data-action="autoscroll"]');

    for (const type of TYPES) {
        const b = document.createElement('button');
        b.className = 'btn active';
        b.textContent = type;
        b.dataset.type = type;
        b.dataset.i18nTitle = 'filterTitle';
        filters.appendChild(b);
    }

    translateElement(root, TEXT);
    onSettingsChange(settings => translateElement(root, TEXT, settings.language));

    function matches(entry) {
        if (!enabledTypes.has(entry.type) && TYPES.includes(entry.type)) return false;
        if (!search) return true;
        return entry.searchText.includes(search);
    }

    function renderRow(entry) {
        const row = document.createElement('div');
        row.className = 'log-row';
        row.dataset.type = entry.type;
        if (entry.level) row.dataset.level = entry.level;
        if (entry.data?.external) row.classList.add('external');
        if (entry.data !== undefined && entry.data !== null) row.classList.add('has-data');

        const time = document.createElement('span');
        time.className = 'log-time';
        time.textContent = new Date(Date.now()).toLocaleTimeString('nl-NL', {
            hour: '2-digit',
            minute: '2-digit'
        });

        const type = document.createElement('span');
        type.className = 'log-type';
        type.textContent = entry.type;

        const name = document.createElement('span');
        name.className = 'log-name';
        name.textContent = entry.name;

        row.append(time, type, name);
        row._entry = entry;
        return row;
    }

    function updateCount() {
        const visible = list.childElementCount;
        count.textContent = visible === entries.length ? `${entries.length}` : `${visible}/${entries.length}`;
        empty.style.display = entries.length ? 'none' : '';
    }

    function rerender() {
        list.replaceChildren(...entries.filter(matches).map(renderRow));
        updateCount();
        scrollToEnd();
    }

    function scrollToEnd() {
        if (autoScroll) body.scrollTop = body.scrollHeight;
    }

    function add({ type = 'custom', name = '', data, level }) {
        const entry = {
            t: performance.now() - startTime,
            type: String(type),
            name: String(name),
            data,
            level,
        };
        entry.searchText = `${entry.type} ${entry.name} ${safeStringify(data)}`.toLowerCase();
        entries.push(entry);

        if (entries.length > MAX_ENTRIES) {
            const dropped = entries.shift();
            if (list.firstElementChild?._entry === dropped) list.firstElementChild.remove();
        }

        if (matches(entry)) {
            list.appendChild(renderRow(entry));
            scrollToEnd();
        }
        updateCount();
    }

    function clear() {
        entries.length = 0;
        list.replaceChildren();
        updateCount();
    }

    list.addEventListener('click', e => {
        const row = e.target.closest('.log-row');
        if (!row || !row.classList.contains('has-data')) return;
        if (getSelection().toString()) return;
        const existing = row.querySelector('.log-data');
        if (existing) return existing.remove();
        const pre = document.createElement('pre');
        pre.className = 'log-data';
        pre.textContent = safeStringify(row._entry.data, 2);
        row.appendChild(pre);
    });

    filters.addEventListener('click', e => {
        const b = e.target.closest('button[data-type]');
        if (!b) return;
        const type = b.dataset.type;
        if (e.altKey) {
            enabledTypes.clear();
            enabledTypes.add(type);
        } else if (enabledTypes.has(type)) {
            enabledTypes.delete(type);
        } else {
            enabledTypes.add(type);
        }
        applyFilters();
    });

    // Double-click: show only this type. The two preceding clicks toggle off/on (net no-op).
    filters.addEventListener('dblclick', e => {
        const b = e.target.closest('button[data-type]');
        if (!b) return;
        getSelection()?.removeAllRanges();
        enabledTypes.clear();
        enabledTypes.add(b.dataset.type);
        applyFilters();
    });

    function applyFilters() {
        for (const btn of filters.children) btn.classList.toggle('active', enabledTypes.has(btn.dataset.type));
        rerender();
    }

    root.querySelector('input[type="search"]').addEventListener('input', e => {
        search = e.target.value.trim().toLowerCase();
        rerender();
    });

    followButton.addEventListener('click', () => {
        autoScroll = !autoScroll;
        followButton.classList.toggle('active', autoScroll);
        scrollToEnd();
    });

    root.querySelector('[data-action="clear"]').addEventListener('click', clear);

    bus?.addEventListener('game:load', () => {
        if (clearOnLoad) clear();
        startTime = performance.now();
    });
    bus?.addEventListener('game:unload', () => add({ type: 'lifecycle', name: 'Game unloaded' }));
    bus?.addEventListener('game:event', e => add(e.detail));

    updateCount();
    return root;
}

function safeStringify(value, indent) {
    if (value === undefined) return '';
    if (typeof value === 'string') return value;
    try {
        return JSON.stringify(value, null, indent);
    } catch {
        return String(value);
    }
}
