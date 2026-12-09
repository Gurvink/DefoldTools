const LANGUAGES = ['en', 'nl'];

import testsJson from './tests.json' with { type: 'json' };
import { getSettings, onSettingsChange } from './settings.js';
import { AUTO_CHECKS } from './auto-tests.js';

const UI = {
    en: {
        title: 'Tests',
        export: 'Export',
        exportTitle: 'Download results as JSON',
        reset: 'Reset',
        markWorking: 'Mark as working',
        markNotWorking: 'Mark as not working',
        paused: 'Game paused',
        checkTests: n => `check the ${n} highlighted test${n === 1 ? '' : 's'}`,
        noTests: 'no tests were given',
        unknownTests: ids => `Unknown test id${ids.length === 1 ? '' : 's'}: ${ids.join(', ')}`,
        continue: 'Continue ▶',
        clearResult: 'Click again to clear the result',
        failedCount: n => `${n} not working`,
        auto: 'auto',
        autoTitle: 'Checked automatically by reading the game. It can\'t be changed by hand.',
        autoWaiting: 'Waiting for a game to load',
        autoUnknown: name => `Unknown automatic check: ${name}`,
        commentToggle: 'Click to add or edit a comment',
        commentPlaceholder: 'Comment',
        hasComment: 'Has a comment',
    },
    nl: {
        title: 'Tests',
        export: 'Exporteren',
        exportTitle: 'Resultaten downloaden als JSON',
        reset: 'Reset',
        markWorking: 'Markeren als werkend',
        markNotWorking: 'Markeren als niet werkend',
        paused: 'Game gepauzeerd',
        checkTests: n => `controleer ${n === 1 ? 'de gemarkeerde test' : `de ${n} gemarkeerde tests`}`,
        noTests: 'er zijn geen tests opgegeven',
        unknownTests: ids => `Onbekende test-id${ids.length === 1 ? '' : "'s"}: ${ids.join(', ')}`,
        continue: 'Doorgaan ▶',
        clearResult: 'Klik nogmaals om het resultaat te wissen',
        failedCount: n => `${n} werkt niet`,
        auto: 'auto',
        autoTitle: 'Wordt automatisch gecontroleerd door de game uit te lezen. Kan niet met de hand worden aangepast.',
        autoWaiting: 'Wachten tot er een game geladen is',
        autoUnknown: name => `Onbekende automatische controle: ${name}`,
        commentToggle: 'Klik om een opmerking toe te voegen of te bewerken',
        commentPlaceholder: 'Opmerking',
        hasComment: 'Heeft een opmerking',
    },
};

const { tree: CATEGORY_TREE, tests: DEFAULT_TESTS } = parseTests(testsJson);

export function createTestsPanel({ bus } = {}) {
    let tests = load();
    let language = getSettings().language;
    const collapsed = new Set();
    const openComments = new Set();
    let pause = null;
    let gameTree = [];
    const autoRunners = new Map();
    let gameLoaded = false;

    function startAutoRunner(test) {
        const create = AUTO_CHECKS[test.auto];
        if (create) autoRunners.set(test.id, create());
    }

    function applyAutoStatus() {
        for (const test of tests) {
            if (test.auto) test.status = autoRunners.get(test.id)?.status() ?? null;
        }
    }

    function autoDetail(test) {
        if (!AUTO_CHECKS[test.auto]) return t('autoUnknown')(test.auto);
        const runner = autoRunners.get(test.id);
        return runner ? runner.detail(language) : t('autoWaiting');
    }

    const root = document.createElement('section');
    root.className = 'panel tests-panel';
    root.innerHTML = `
        <header class="panel-header">
            <h2 class="panel-title"></h2>
            <span class="tests-count"></span>
            <span class="spacer"></span>
            <button class="btn" data-action="export"></button>
            <button class="btn" data-action="reset"></button>
        </header>
        <div class="tests-progress"><div class="bar-pass"></div><div class="bar-fail"></div></div>
        <div class="tests-pause" hidden>
            <div class="tests-pause-text">
                <strong></strong>
                <span class="tests-pause-detail"></span>
                <span class="tests-pause-unknown"></span>
            </div>
            <button class="btn btn-primary" type="button" data-action="continue"></button>
        </div>
        <div class="panel-body">
            <div class="tests-list"></div>
        </div>
    `;

    const list = root.querySelector('.tests-list');
    const count = root.querySelector('.tests-count');
    const barPass = root.querySelector('.bar-pass');
    const barFail = root.querySelector('.bar-fail');

    function renderCount(element, list) {
        const pass = list.filter(test => test.status === 'pass').length;
        const fail = list.filter(test => test.status === 'fail').length;
        element.replaceChildren(`${pass}/${list.length}`);
        if (fail) {
            const failed = document.createElement('span');
            failed.className = 'count-fail';
            failed.textContent = ` · ${fail} ✗`;
            failed.title = t('failedCount')(fail);
            element.appendChild(failed);
        }
        return { pass, fail };
    }
    const exportButton = root.querySelector('[data-action="export"]');
    const resetButton = root.querySelector('[data-action="reset"]');

    const t = key => (UI[language] || UI.en)[key];
    const testsIn = node => tests.filter(test => test.categoryKey === node.key || test.categoryKey.startsWith(node.key + '/'));

    function render() {
        root.querySelector('.panel-title').textContent = t('title');
        exportButton.textContent = t('export');
        exportButton.title = t('exportTitle');
        resetButton.textContent = t('reset');
        resetButton.title = t('resetTitle');

        applyAutoStatus();

        // The list is rebuilt on every render (also from game events), so keep the cursor in a comment box being typed in.
        const focused = document.activeElement?.matches?.('.test-comment-input') && list.contains(document.activeElement)
            ? { id: document.activeElement.closest('.test-item').dataset.id, start: document.activeElement.selectionStart, end: document.activeElement.selectionEnd }
            : null;
        list.replaceChildren(...mergeTrees(CATEGORY_TREE, gameTree).map(renderCategory).filter(Boolean));
        if (focused) {
            const input = [...list.querySelectorAll('.test-comment-input')].find(x => x.closest('.test-item').dataset.id === focused.id);
            input?.focus();
            input?.setSelectionRange(focused.start, focused.end);
        }
        renderPause();

        const { pass, fail } = renderCount(count, tests);
        barPass.style.width = tests.length ? `${(pass / tests.length) * 100}%` : '0';
        barFail.style.width = tests.length ? `${(fail / tests.length) * 100}%` : '0';

        publishChecked();
    }

    function publishChecked() {
        const ids = tests.filter(test => test.status).map(test => test.id);
        bus?.dispatchEvent(new CustomEvent('tests:checked', { detail: { ids } }));
    }

    function renderCategory(node) {
        const all = testsIn(node);
        if (!all.length) return null;
        const details = document.createElement('details');
        details.className = 'test-category';
        details.dataset.key = node.key;
        details.open = !collapsed.has(node.key);
        const summary = document.createElement('summary');
        const name = document.createElement('span');
        name.className = 'category-name';
        name.textContent = node.name;
        summary.appendChild(name);
        const progress = document.createElement('span');
        progress.className = 'category-count';
        const { pass, fail } = renderCount(progress, all);
        if (fail) details.classList.add('has-fail');
        else if (pass === all.length) details.classList.add('complete');
        summary.appendChild(progress);
        details.appendChild(summary);

        const own = tests.filter(test => test.categoryKey === node.key);
        if (own.length) {
            const ul = document.createElement('ul');
            ul.className = 'tests-items';
            ul.append(...own.map(renderTest));
            details.appendChild(ul);
        }
        details.append(...node.children.map(renderCategory).filter(Boolean));
        return details;
    }

    function renderTest(test) {
        const li = document.createElement('li');
        li.className = 'test-item' + (test.status ? ` status-${test.status}` : '') + (pause?.ids.has(test.id) ? ' highlighted' : '');
        li.dataset.id = test.id;
        
        if (test.auto) li.classList.add('auto');
        li.title = test.auto ? t('autoTitle') : '';

        const marks = document.createElement('div');
        marks.className = 'test-marks';
        if (test.auto) {
            const mark = document.createElement('span');
            mark.className = 'test-auto-mark';
            mark.textContent = test.status === 'pass' ? '✓' : test.status === 'fail' ? '✗' : '…';
            marks.appendChild(mark);
        }
        for (const [status, symbol, label] of test.auto ? [] : [['pass', '✓', 'markWorking'], ['fail', '✗', 'markNotWorking']]) {
            const button = document.createElement('button');
            button.className = `test-mark mark-${status}`;
            button.type = 'button';
            button.dataset.status = status;
            button.textContent = symbol;
            button.title = test.status === status ? t('clearResult') : t(label);
            button.setAttribute('aria-pressed', String(test.status === status));
            marks.appendChild(button);
        }

        const text = document.createElement('div');
        text.className = 'test-text';
        const title = document.createElement('span');
        title.className = 'test-title';
        title.textContent = translate(test.title, language);
        title.title = t('commentToggle');
        if (test.comment?.trim()) {
            const icon = document.createElement('span');
            icon.className = 'test-comment-icon';
            icon.textContent = '💬';
            icon.title = t('hasComment');
            title.appendChild(icon);
        }
        if (test.auto) {
            const badge = document.createElement('span');
            badge.className = 'test-auto-badge';
            badge.textContent = t('auto');
            title.appendChild(badge);
        }
        text.appendChild(title);
        const description = translate(test.description, language);
        if (description) {
            const desc = document.createElement('span');
            desc.className = 'test-desc';
            desc.textContent = description;
            text.appendChild(desc);
        }
        if (test.auto) {
            const result = document.createElement('span');
            result.className = 'test-auto-detail';
            result.textContent = autoDetail(test);
            text.appendChild(result);
        }
        if (openComments.has(test.id)) {
            const input = document.createElement('textarea');
            input.className = 'test-comment-input';
            input.rows = 2;
            input.placeholder = t('commentPlaceholder');
            input.value = test.comment || '';
            text.appendChild(input);
        }

        li.append(marks, text);
        return li;
    }

    const logEvent = (name, data, level) =>
        bus?.dispatchEvent(new CustomEvent('game:event', { detail: { type: 'lifecycle', name, data, level } }));

    bus?.addEventListener('game:tests', e => {
        let parsed;
        try {
            parsed = parseTests(e.detail.tests, e.detail.category || 'GAME', true);
        } catch (err) {
            logEvent(`AuditTool.addTests: could not read the tests (${err.message})`, e.detail, 'error');
            return;
        }
        const added = [];
        const updated = [];
        const skipped = [];
        for (const test of parsed.tests) {
            const index = tests.findIndex(x => x.id === test.id);
            if (index === -1) {
                tests.push(test);
                added.push(test.id);
                if (gameLoaded && test.auto) startAutoRunner(test);
            } else if (tests[index].fromGame) {
                test.status = tests[index].status;
                test.comment = tests[index].comment;
                tests[index] = test;
                updated.push(test.id);
            } else {
                skipped.push(test.id);
            }
        }
        gameTree = mergeTrees(gameTree, parsed.tree);
        render();

        const parts = [`${added.length} added`];
        if (updated.length) parts.push(`${updated.length} already there`);
        if (skipped.length) parts.push(`${skipped.length} skipped (id already in tests.json: ${skipped.join(', ')})`);
        logEvent(`Game added tests: ${parts.join(', ')}`, { added, updated, skipped }, skipped.length ? 'warn' : undefined);
    });

    bus?.addEventListener('game:completetest', e => {
        const { id, result } = e.detail;
        console.log(`AuditTool.completeTest: test ${id} marked as ${result ? 'pass' : 'fail'} by the game`);
        const test = tests.find(x => x.id === id);
        if (!test) {
            logEvent(`AuditTool.completeTest: unknown test id ${id}`, e.detail, 'warn');
            return;
        }
        if (test.auto) {
            logEvent(`AuditTool.completeTest: test ${id} is checked automatically and can't be set by the game`, e.detail, 'warn');
            return;
        }
        test.status = result ? 'pass' : 'fail';
        render();
    });

    bus?.addEventListener('tests:request-checked', publishChecked);

    function restartAutoTests() {
        autoRunners.clear();
        tests.filter(test => test.auto).forEach(startAutoRunner);
        render();
    }

    bus?.addEventListener('game:load', () => {
        if (gameTree.length) {
            tests = tests.filter(test => !test.fromGame);
            gameTree = [];
        }
        gameLoaded = true;
        restartAutoTests();
    });

    bus?.addEventListener('game:reset-save', () => {
        if (gameLoaded) restartAutoTests();
    });

    bus?.addEventListener('game:unload', () => {
        gameLoaded = false;
    });

    bus?.addEventListener('game:event', e => {
        let changed = false;
        for (const runner of autoRunners.values()) {
            if (runner.event(e.detail)) changed = true;
        }
        if (changed) render();
    });


    const pauseBox = root.querySelector('.tests-pause');

    function renderPause() {
        pauseBox.hidden = !pause;
        if (!pause) return;
        const count = tests.filter(test => pause.ids.has(test.id)).length;
        pauseBox.querySelector('strong').textContent = t('paused');
        pauseBox.querySelector('.tests-pause-detail').textContent =
            (pause.message ? `${pause.message} — ` : '') + (count ? t('checkTests')(count) : t('noTests'));
        pauseBox.querySelector('.tests-pause-unknown').textContent = pause.unknown.length ? t('unknownTests')(pause.unknown) : '';
        pauseBox.querySelector('[data-action="continue"]').textContent = t('continue');
    }

    bus?.addEventListener('game:pause', e => {
        const ids = new Set(e.detail.tests);
        const known = tests.filter(test => ids.has(test.id));
        pause = {
            ids,
            message: e.detail.message,
            unknown: [...ids].filter(id => !known.some(test => test.id === id)),
        };
        for (const test of known) {
            const parts = test.categoryKey.split('/');
            parts.forEach((_, i) => collapsed.delete(parts.slice(0, i + 1).join('/')));
        }
        render();
        list.querySelector('.test-item.highlighted')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });

    bus?.addEventListener('game:resume', () => {
        clearTimeout(autoContinueTimer);
        pause = null;
        render();
    });

    pauseBox.querySelector('[data-action="continue"]').addEventListener('click', () => {
        bus?.dispatchEvent(new CustomEvent('game:request-resume'));
    });

    list.addEventListener('toggle', e => {
        const details = e.target;
        if (!details.matches?.('.test-category')) return;
        if (details.open) collapsed.delete(details.dataset.key);
        else collapsed.add(details.dataset.key);
    }, true);

    list.addEventListener('click', e => {
        if (e.target.closest('.test-title, .test-desc, .test-auto-detail')) {
            toggleComment(e.target.closest('.test-item').dataset.id);
            return;
        }
        const button = e.target.closest('button.test-mark');
        if (!button) return;
        const test = tests.find(x => x.id === button.closest('.test-item').dataset.id);
        if (test.auto) return;
        const status = button.dataset.status;
        test.status = test.status === status ? null : status;
        render();
        scheduleAutoContinue();
    });

    function toggleComment(id) {
        if (openComments.has(id)) openComments.delete(id);
        else openComments.add(id);
        render();
        const input = [...list.querySelectorAll('.test-comment-input')].find(x => x.closest('.test-item').dataset.id === id);
        if (input) {
            input.focus();
            input.setSelectionRange(input.value.length, input.value.length);
        }
    }

    list.addEventListener('input', e => {
        if (!e.target.matches('.test-comment-input')) return;
        const item = e.target.closest('.test-item');
        const test = tests.find(x => x.id === item.dataset.id);
        if (!test) return;
        test.comment = e.target.value;
        const title = item.querySelector('.test-title');
        let icon = title.querySelector('.test-comment-icon');
        if (test.comment.trim() && !icon) {
            icon = document.createElement('span');
            icon.className = 'test-comment-icon';
            icon.textContent = '💬';
            icon.title = t('hasComment');
            title.insertBefore(icon, title.querySelector('.test-auto-badge'));
        } else if (!test.comment.trim()) {
            icon?.remove();
        }
    });

    const AUTO_CONTINUE_DELAY = 200;
    let autoContinueTimer = null;

    function allHighlightedChecked() {
        if (!pause) return false;
        const highlighted = tests.filter(test => pause.ids.has(test.id));
        return highlighted.length > 0 && highlighted.every(test => test.status);
    }

    function scheduleAutoContinue() {
        clearTimeout(autoContinueTimer);
        if (!allHighlightedChecked()) return;
        autoContinueTimer = setTimeout(() => {
            if (allHighlightedChecked()) {
                bus?.dispatchEvent(new CustomEvent('game:request-resume', { detail: { reason: 'all tests checked' } }));
            }
        }, AUTO_CONTINUE_DELAY);
    }

    onSettingsChange(settings => {
        if (settings.language === language) return;
        language = settings.language;
        render();
    });

    resetButton.addEventListener('click', () => {
        tests = [...load(), ...tests.filter(test => test.fromGame).map(test => ({ ...test, status: null, comment: '' }))];
        openComments.clear();
        render();
    });

    exportButton.addEventListener('click', () => {
        const report = {
            exportedAt: new Date().toISOString(),
            working: tests.filter(test => test.status === 'pass').length,
            notWorking: tests.filter(test => test.status === 'fail').length,
            untested: tests.filter(test => !test.status).length,
            total: tests.length,
            tests: tests.map(test => ({
                id: test.id,
                category: test.categoryKey,
                ...(test.auto && { automatic: true, detail: autoDetail(test) }),
                result: test.status === 'pass' ? 'works' : test.status === 'fail' ? 'does not work' : 'untested',
                ...(test.comment?.trim() && { comment: test.comment.trim() }),
            })),
        };
        download(`audit-tests-${Date.now()}.json`, JSON.stringify(report, null, 2));
    });

    render();
    return root;
}

function load() {
    return DEFAULT_TESTS.map(test => ({ ...test, status: null }));
}

function parseTests(json, defaultCategory = 'Tests', fromGame = false) {
    if (Array.isArray(json)) json = { [defaultCategory]: json };
    if (!json || typeof json !== 'object') throw new Error('expected a list of tests or an object of categories');
    const tests = [];
    const walk = (groups, parentKey) => Object.entries(groups).map(([name, value]) => {
        const key = parentKey ? `${parentKey}/${name}` : name;
        const node = { name, key, children: [] };
        if (Array.isArray(value)) {
            for (const raw of value) {
                const test = makeTest(raw, key);
                if (test) tests.push(fromGame ? { ...test, fromGame: true } : test);
            }
        } else if (value && typeof value === 'object') {
            node.children = walk(value, key);
        }
        return node;
    });
    return { tree: walk(json, ''), tests };
}

function mergeTrees(a, b) {
    const result = a.map(node => ({ ...node }));
    for (const node of b) {
        const same = result.find(x => x.key === node.key);
        if (same) same.children = mergeTrees(same.children, node.children);
        else result.push(node);
    }
    return result;
}

function makeTest(raw, categoryKey) {
    if (!raw || typeof raw !== 'object') return null;
    const texts = field => Object.fromEntries(
        LANGUAGES.map(l => [l, String(raw[`${field}_${l}`] || raw[field] || '').trim()]));
    const title = texts('title');
    if (!Object.values(title).some(Boolean)) return null;
    return {
        id: raw.id || `${categoryKey}/${title.en || title.nl}`,
        title,
        description: texts('description'),
        categoryKey,
        status: null,
        ...(raw.auto && { auto: String(raw.auto) }),
    };
}

function translate(texts, language) {
    return texts[language] || LANGUAGES.map(l => texts[l]).find(Boolean) || '';
}

function download(filename, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: filename });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
