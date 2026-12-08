(function () {
    'use strict';
    if (window.AuditTool || window.parent === window) return;

    let parentWindow = window.parent;
    let bridgeUrl = document.currentScript && document.currentScript.src;
    let originalLog = console.log;

    let processGameConfig = () => { originalLog('AuditTool game_config: processGameConfig not loaded yet'); };
    import("./game_specific/game-detector.js").then(module => {
        if (module && module.processGameConfig) {
            processGameConfig = module.processGameConfig;
        }
    })

    let fakeDateStart = null;
    try { fakeDateStart = Number(localStorage.getItem('audit-tool:game-date')) || null; } catch (e) { /* storage unavailable */ }
    if (fakeDateStart) {
        let NativeDate = Date;
        let dateOffset = fakeDateStart - NativeDate.now();
        let FakeDate = function () {
            if (!(this instanceof FakeDate)) return new NativeDate(NativeDate.now() + dateOffset).toString();
            let args = arguments.length ? Array.prototype.slice.call(arguments) : [NativeDate.now() + dateOffset];
            return new (Function.prototype.bind.apply(NativeDate, [null].concat(args)))();
        };
        FakeDate.prototype = NativeDate.prototype;
        FakeDate.now = function () { return NativeDate.now() + dateOffset; };
        FakeDate.parse = NativeDate.parse;
        FakeDate.UTC = NativeDate.UTC;
        FakeDate.FormattedNow = () => {const date = new Date(FakeDate.now()); return date.getFullYear() + '-' + (date.getMonth() + 1) + '-' + date.getDate();};
        window.Date = FakeDate;
    }

    function send(type, name, data, level) {
        let msg = { __auditBridge: true, type: type, name: String(name), level: level };
        if (data !== undefined) msg.data = toCloneable(data);
        try {
            parentWindow.postMessage(msg, '*');
        } catch (e) {
            msg.data = String(data);
            parentWindow.postMessage(msg, '*');
        }
    }

    parentWindow.send = send;
    window.send = send;

    function toCloneable(value) {
        if (value === null || typeof value !== 'object') return value;
        if (value instanceof Error) return { message: value.message, stack: value.stack };
        try { return JSON.parse(JSON.stringify(value)); } catch (e) { return String(value); }
    }

    function format(arg) {
        if (typeof arg === 'string') return arg;
        if (arg instanceof Error) return arg.stack || arg.message;
        try { return JSON.stringify(arg); } catch (e) { return String(arg); }
    }

    function isExternal(url) {
        try { return new URL(url, location.href).host !== location.host; } catch (e) { return false; }
    }

    function sizeOf(data) {
        if (data == null) return 0;
        if (typeof data === 'string') return new Blob([data]).size;
        if (data.byteLength !== undefined) return data.byteLength;
        if (data.size !== undefined) return data.size;
        return undefined;
    }

    function shortUrl(url) {
        try {
            let u = new URL(url, location.href);
            if (u.origin !== location.origin) return u.href;
            let base = location.href.slice(0, location.href.lastIndexOf('/') + 1);
            return u.href.indexOf(base) === 0 ? u.href.slice(base.length) : u.pathname;
        } catch (e) { return String(url); }
    }

    window.AuditTool = {
        event: function (name, data) {
            if (typeof data === 'string') {
                try { data = JSON.parse(data); } catch (e) { originalLog('AuditTool.event: the data is not valid JSON', { name: name, data: data }); }
            }
            send('custom', name, data);
        },
        log: function () {
            send('custom', Array.prototype.map.call(arguments, format).join(' '));
        },
        pause: function (tests, message) {
            pauseGame(parseTestIds(tests), message);
        },
        addTests: function (tests, category) {
            if (typeof tests === 'string') {
                try { tests = JSON.parse(tests); } catch (e) {
                    send('error', 'AuditTool.addTests: the tests are not valid JSON', { tests: tests });
                    return;
                }
            }
            send('tests', 'Tests added by the game', { tests: tests, category: category ? String(category) : '' });
        },
        completeTest: function (id, result) {
            send('completetest', 'Test completed by the game', { id: String(id), result: !!result });
        },
    };

    let wasmMemories = [];
    if (window.WebAssembly && WebAssembly.Memory) {
        let NativeMemory = WebAssembly.Memory;
        let trackMemory = function (m) { if (m && wasmMemories.indexOf(m) < 0) wasmMemories.push(m); };
        let trackInstance = function (instance) {
            try {
                let exports = instance && instance.exports;
                for (let key in exports) if (exports[key] instanceof NativeMemory) trackMemory(exports[key]);
            } catch (e) { originalLog('AuditTool trackInstance error:', e); }
        };
        let AuditMemory = function (descriptor) {
            let memory = new NativeMemory(descriptor);
            trackMemory(memory);
            return memory;
        };
        AuditMemory.prototype = NativeMemory.prototype;
        WebAssembly.Memory = AuditMemory;
        ['instantiate', 'instantiateStreaming'].forEach(function (name) {
            let original = WebAssembly[name];
            if (!original) return;
            WebAssembly[name] = function () {
                return original.apply(WebAssembly, arguments).then(function (result) {
                    trackInstance(result && result.instance ? result.instance : result);
                    return result;
                });
            };
        });
    }

    let paused = false;
    let heldFrames = [];
    let audioContexts = [];
    let suspendedByPause = [];
    let nativeRequestFrame = window.requestAnimationFrame.bind(window);
    let nativeCancelFrame = window.cancelAnimationFrame.bind(window);

    let frameCount = 0;
    let lastFrameTime = null;
    let worstFrameMs = 0;

    function noteFrame(time) {
        if (time === lastFrameTime) return;
        if (lastFrameTime !== null) {
            let dt = time - lastFrameTime;
            if (dt > worstFrameMs && dt < 1000) worstFrameMs = dt;
        }
        lastFrameTime = time;
        frameCount++;
    }

    window.requestAnimationFrame = function (callback) {
        let id = nativeRequestFrame(function (time) {
            if (paused) { heldFrames.push({ id: id, callback: callback }); return; }
            noteFrame(time);
            callback(time);
        });
        return id;
    };
    window.cancelAnimationFrame = function (id) {
        heldFrames = heldFrames.filter(function (f) { return f.id !== id; });
        return nativeCancelFrame(id);
    };

    function parseTestIds(tests) {
        if (typeof tests === 'string') {
            try { tests = JSON.parse(tests); } catch (e) { tests = tests.split(','); }
        }
        if (tests == null) return [];
        if (!Array.isArray(tests)) tests = [tests];
        return tests.map(function (t) { return String(t).trim(); }).filter(Boolean);
    }

    let checkedTests = {};

    function pauseGame(tests, message) {
        if (paused) return;

        if (tests.length <= 0) {
            return;
        }

        if (tests.every(function (id) { return checkedTests[id]; })) {
            return;
        }

        paused = true;
        suspendedByPause = audioContexts.filter(function (ctx) { return ctx.state === 'running'; });
        suspendedByPause.forEach(function (ctx) { ctx.suspend(); });
        send('pause', message ? String(message) : 'Paused', { tests: tests, message: message ? String(message) : '' });
    }

    function resumeGame() {
        if (!paused) return;
        paused = false;
        suspendedByPause.forEach(function (ctx) { ctx.resume(); });
        suspendedByPause = [];
        let frames = heldFrames;
        heldFrames = [];
        lastFrameTime = null;
        if (frames.length) {
            nativeRequestFrame(function (time) {
                noteFrame(time);
                frames.forEach(function (f) { f.callback(time); });
            });
        }
    }

    window.addEventListener('message', function (e) {
        if (e.source !== parentWindow || !e.data) return;
        if (e.data.__auditControl === 'resume') resumeGame();
        if (e.data.__auditControl === 'checked') {
            checkedTests = {};
            (e.data.ids || []).forEach(function (id) { checkedTests[id] = true; });
        }
    });

    function parseLuaObject(text) {
        const json = text
            .replace(/--\[\[0x[0-9a-f]+\]\]/gi, "")
            .replace(/\\n/g, "\n")
            .replace(/function:\s*(0x[0-9a-f]+)/gi, '"function: $1"')
            .replace(/(\w+)\s*=/g, '"$1":')
            .replace(/\bnil\b/g, "null")
            .replace(/,\s*}/g, "}");

        return JSON.parse(json);
    }

    function parseGameConfig(args) {
        let text = typeof args[0] === 'string' ? args[0] : '';
        const start = text.indexOf("{");

        if (start === -1) return null;

        let depth = 0;

        for (let i = start; i < text.length; i++) {
            if (text[i] === "{") depth++;
            if (text[i] === "}") depth--;

            if (depth === 0) {
                let raw = text.slice(start, i + 1);
                return parseLuaObject(raw);
            }
        }

        return null;
    }

    let blockedUrls = {};

    let responseHooks = [];
    window.__auditAddResponseHook = function (match, modify) {
        responseHooks.push({ match: match, modify: modify });
    };

    function findResponseHook(url) {
        for (let i = 0; i < responseHooks.length; i++) {
            let m = responseHooks[i].match;
            if (typeof m === 'function' ? m(url) : m instanceof RegExp ? m.test(url) : url.indexOf(m) !== -1) {
                return responseHooks[i];
            }
        }
        return null;
    }

    function applyResponseHook(hook, text, info) {
        let data = text;
        let isJson = false;
        try { data = JSON.parse(text); isJson = true; } catch (e) { /* not JSON, pass text */ }
        let result;
        try {
            result = hook.modify(data, info);
        } catch (e) {
            originalLog('AuditTool response hook error:', e);
            return text;
        }
        if (result === undefined) result = data;
        let out = typeof result === 'string' ? result : JSON.stringify(result);
        send('custom', 'Response modified: ' + info.method + ' ' + shortUrl(info.url), { url: info.url, json: isJson });
        return out;
    }

    function catchDebugUrl(url) {
        let debugUrl = new URL(url).origin;
        if (!blockedUrls[debugUrl]) {
            blockedUrls[debugUrl] = (data) => {
                originalLog('AuditTool blocked URL:', debugUrl, data);
            };
            send('custom', 'Blocked URL: ' + debugUrl, { url: url });
        }
    }


    ['log', 'info', 'warn', 'error', 'debug'].forEach(function (level) {
        let original = console[level];
        console[level] = function () {
            try {

                let text = typeof arguments[0] === 'string' ? arguments[0] : '';

                if (text.includes('game_config=')) {
                    let gameConfig = parseGameConfig(arguments);
                    if (gameConfig) {
                        processGameConfig(gameConfig);
                    }
                }

                if (text.includes("link:")) {
                    let linkMatch = text.match(/link:\s*(\S+)/);
                    if (linkMatch) {
                        let link = linkMatch[1];
                        catchDebugUrl(link);
                    }
                }

                if (text.startsWith('DEBUG:SCRIPT')) {
                    send('Defold', Array.prototype.map.call(arguments, format).join(' '), undefined, level);
                } else {
                    send('console', Array.prototype.map.call(arguments, format).join(' '), undefined, level);
                }
            } catch (e) { originalLog('AuditTool console hook error:', e); }
            return original.apply(console, arguments);
        };
    });

    window.addEventListener('error', function (e) {
        if (e.target && e.target !== window) {
            let src = e.target.src || e.target.href || '';
            send('error', 'Failed to load ' + (e.target.tagName || 'resource').toLowerCase() + ': ' + shortUrl(src), { url: src });
            return;
        }
        send('error', e.message || 'Error', {
            source: e.filename, line: e.lineno, column: e.colno,
            stack: e.error && e.error.stack,
        }, undefined, e.filename ? 'js ' + shortUrl(e.filename) + ':' + e.lineno : undefined);
    }, true);

    window.addEventListener('unhandledrejection', function (e) {
        let r = e.reason;
        send('error', 'Unhandled promise rejection: ' + (r && r.message ? r.message : format(r)), r instanceof Error ? r : undefined);
    });

    if (window.fetch) {
        let originalFetch = window.fetch;
        window.fetch = function (input, init) {
            
            let url = typeof input === 'string' ? input : (input && input.url) || String(input);
            let method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
            let start = performance.now();

            return originalFetch.apply(this, arguments).then(function (res) {
                send('network', method + ' ' + res.status + ' ' + shortUrl(url), {
                    url: res.url || url, method: method, status: res.status,
                    ms: Math.round(performance.now() - start), external: isExternal(url), via: 'fetch',
                }, res.ok ? undefined : 'warn');

                let hook = findResponseHook(res.url || url);
                if (!hook) return res;

                return res.clone().text().then(function (text) {
                    let out = applyResponseHook(hook, text, { url: res.url || url, method: method, status: res.status });
                    return new Response(out, { status: res.status, statusText: res.statusText, headers: res.headers });
                });

            }, function (err) {
                send('network', method + ' FAILED ' + shortUrl(url), {
                    url: url, method: method, error: String(err), external: isExternal(url), via: 'fetch',
                }, 'error');
                throw err;
            });
        };
    }

    let xhrResponseGet = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'response').get;
    let xhrResponseTextGet = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseText').get;

    // Overrides response/responseText on this XHR instance so the game reads the modified body,
    // regardless of whether it uses onload, onreadystatechange or addEventListener.
    function patchXhrResponse(xhr, hook, info) {
        let cached = null;
        function modifiedText() {
            if (cached !== null) return cached;
            let type = xhr.responseType;
            let text;
            if (type === '' || type === 'text') text = xhrResponseTextGet.call(xhr);
            else if (type === 'arraybuffer') text = new TextDecoder().decode(xhrResponseGet.call(xhr));
            else if (type === 'json') text = JSON.stringify(xhrResponseGet.call(xhr));
            else return null; // blob/document: not supported
            cached = applyResponseHook(hook, text, { url: xhr.responseURL || info.url, method: info.method, status: xhr.status });
            return cached;
        }
        Object.defineProperty(xhr, 'responseText', {
            configurable: true,
            get: function () {
                if (xhr.readyState !== 4) return xhrResponseTextGet.call(xhr);
                let t = modifiedText();
                return t === null ? xhrResponseTextGet.call(xhr) : t;
            },
        });
        Object.defineProperty(xhr, 'response', {
            configurable: true,
            get: function () {
                if (xhr.readyState !== 4) return xhrResponseGet.call(xhr);
                let t = modifiedText();
                if (t === null) return xhrResponseGet.call(xhr);
                let type = xhr.responseType;
                if (type === 'arraybuffer') return new TextEncoder().encode(t).buffer;
                if (type === 'json') return JSON.parse(t);
                return t;
            },
        });
    }

    let xhrOpen = XMLHttpRequest.prototype.open;
    let xhrSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
        this.__audit = { method: String(method).toUpperCase(), url: String(url) };
        return xhrOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
        let xhr = this;
        let info = xhr.__audit;
        if (info) {
            let start = performance.now();
            xhr.addEventListener('loadend', function () {
                let failed = xhr.status === 0;
                send('network', info.method + ' ' + (failed ? 'FAILED' : xhr.status) + ' ' + shortUrl(info.url), {
                    url: xhr.responseURL || info.url, method: info.method, status: xhr.status,
                    ms: Math.round(performance.now() - start), external: isExternal(info.url), via: 'xhr',
                }, failed ? 'error' : xhr.status >= 400 ? 'warn' : undefined);
            });
        }

        let hook = info && findResponseHook(info.url);
        if (hook) patchXhrResponse(xhr, hook, info);

        if (info && blockedUrls[info.url]) {
            blockedUrls[info.url]({ method: info.method, url: info.url });
            send('custom', 'XHR to ' + info.url + ' blocked: ' + info.method + ' ' + shortUrl(info.url));
        }


        return xhrSend.apply(this, arguments);

    };

    let loadedBytes = 0;
    let loadedCount = 0;

    if (window.PerformanceObserver) {
        try { performance.setResourceTimingBufferSize(5000); } catch (e) { originalLog('AuditTool resource timing buffer error:', e); }
        try {
            new PerformanceObserver(function (list) {
                list.getEntries().forEach(function (entry) {
                    if (entry.name !== bridgeUrl) {
                        loadedBytes += entry.encodedBodySize || entry.decodedBodySize || entry.transferSize || 0;
                        loadedCount++;
                    }
                    let kind = entry.initiatorType || 'other';
                    if (kind === 'fetch' || kind === 'xmlhttprequest' || kind === 'beacon') return;
                    if (entry.name === bridgeUrl) return;
                    let status = entry.responseStatus;
                    send('network', 'GET ' + (status || '') + (status ? ' ' : '') + shortUrl(entry.name) + ' (' + kind + ')', {
                        url: entry.name, method: 'GET', status: status || undefined, initiator: kind,
                        ms: Math.round(entry.duration), bytes: entry.transferSize || undefined,
                        external: isExternal(entry.name), via: 'resource',
                    }, status >= 400 ? 'warn' : undefined);
                });
            }).observe({ type: 'resource', buffered: true });
        } catch (e) { originalLog('AuditTool resource timing observer error:', e); }
    }

    if (navigator.sendBeacon) {
        let originalBeacon = navigator.sendBeacon.bind(navigator);
        navigator.sendBeacon = function (url, data) {
            let queued = originalBeacon(url, data);
            send('network', 'BEACON ' + shortUrl(url), {
                url: String(url), method: 'POST', bytes: sizeOf(data), queued: queued,
                external: isExternal(url), via: 'beacon',
            }, queued ? undefined : 'warn');
            return queued;
        };
    }

    let originalOpen = window.open;
    window.open = function (url) {
        send('network', 'WINDOW.OPEN ' + shortUrl(url || 'about:blank'), { url: url && String(url), external: isExternal(url || ''), via: 'window.open' });
        return originalOpen.apply(window, arguments);
    };

    window.addEventListener('pagehide', function () {
        send('lifecycle', 'Page unloading (the game navigated away or was reloaded)');
    });

    send('lifecycle', 'Bridge attached');
    if (fakeDateStart) send('lifecycle', 'Game date forced to ' + new Date().toString(), { start: fakeDateStart });
    document.addEventListener('DOMContentLoaded', function () { send('lifecycle', 'DOMContentLoaded'); });
    window.addEventListener('load', function () { send('lifecycle', 'Page loaded'); });

    let startedAt = performance.now();
    let engineStartMs = null;
    let enginePoll = setInterval(function () {
        if (window.Module && window.Module.calledRun) {
            clearInterval(enginePoll);
            engineStartMs = Math.round(performance.now());
            send('lifecycle', 'Defold engine started', { ms: Math.round(performance.now() - startedAt) });
        } else if (performance.now() - startedAt > 120000) {
            clearInterval(enginePoll);
        }
    }, 100);

    function wasmBytes() {
        let buffers = [];
        wasmMemories.forEach(function (m) {
            try { if (buffers.indexOf(m.buffer) < 0) buffers.push(m.buffer); } catch (e) { originalLog('AuditTool wasmBytes error:', e); }
        });
        try {
            let heap = window.Module && window.Module.HEAPU8;
            if (heap && buffers.indexOf(heap.buffer) < 0) buffers.push(heap.buffer);
        } catch (e) { originalLog('AuditTool wasmBytes error:', e); }
        if (!buffers.length) return null;
        return buffers.reduce(function (sum, b) { return sum + b.byteLength; }, 0);
    }

    let lastSampleAt = performance.now();
    setInterval(function () {
        let now = performance.now();
        let elapsed = now - lastSampleAt;
        lastSampleAt = now;

        let heap = performance.memory
            ? { used: performance.memory.usedJSHeapSize, total: performance.memory.totalJSHeapSize, limit: performance.memory.jsHeapSizeLimit }
            : null;
        let nav = performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
        let docBytes = nav ? (nav.encodedBodySize || nav.decodedBodySize || nav.transferSize || 0) : 0;

        send('stats', 'Stats', {
            fps: elapsed > 0 ? frameCount * 1000 / elapsed : 0,
            worstFrameMs: Math.round(worstFrameMs * 10) / 10,
            paused: paused,
            hidden: document.visibilityState === 'hidden',
            heap: heap,
            wasm: wasmBytes(),
            dpr: window.devicePixelRatio,
            loaded: { bytes: loadedBytes + docBytes, count: loadedCount + (nav ? 1 : 0) },
            loadMs: nav && nav.loadEventEnd > 0 ? Math.round(nav.loadEventEnd) : null,
            engineMs: engineStartMs,
        });
        frameCount = 0;
        worstFrameMs = 0;
    }, 1000);
})();
