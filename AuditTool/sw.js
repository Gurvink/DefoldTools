const CACHE_NAME = 'audit-tool-game';
const GAME_PREFIX = new URL('game/', self.registration.scope).href;
const REMOTE_PREFIX = GAME_PREFIX + 'remote/';
const PROXY_URL = new URL('proxy', self.registration.scope).href;
const BRIDGE_URL = new URL('bridge.js', self.registration.scope).href;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);
    url.hash = '';
    if (url.href.startsWith(REMOTE_PREFIX)) {
        event.respondWith(serveRemote(event.request, url));
    } else if (url.href.startsWith(GAME_PREFIX)) {
        event.respondWith(serveDropped(url));
    }
});

async function serveDropped(url) {
    url.search = '';
    const cache = await caches.open(CACHE_NAME);
    let key = url.href;
    if (key.endsWith('/')) key += 'index.html';
    const response = await cache.match(key);
    if (response) return response;
    return new Response(`Not found in dropped build: ${decodeURIComponent(url.pathname)}`, {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
}

async function serveRemote(request, url) {
    const rest = url.href.slice(REMOTE_PREFIX.length);
    const slash = rest.indexOf('/');
    let base;
    try {
        base = fromBase64Url(slash < 0 ? rest : rest.slice(0, slash));
    } catch {
        return new Response('Bad remote game URL', { status: 400 });
    }
    const path = slash < 0 ? '' : rest.slice(slash + 1);
    const target = new URL(path, base).href;

    const init = { method: request.method, headers: {} };
    const contentType = request.headers.get('Content-Type');
    if (contentType) init.headers['Content-Type'] = contentType;
    if (!['GET', 'HEAD'].includes(request.method)) init.body = await request.arrayBuffer();

    const upstream = await fetch(`${PROXY_URL}?url=${encodeURIComponent(target)}`, init);
    if (!(upstream.headers.get('Content-Type') || '').includes('text/html')) return upstream;

    const html = injectBridge(await upstream.text());
    return new Response(html, {
        status: upstream.status,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
}

function injectBridge(html) {
    const tag = `<script src="${BRIDGE_URL}"></script>`;
    const head = html.match(/<head[^>]*>/i);
    if (head) return html.replace(head[0], head[0] + tag);
    return tag + html;
}

function fromBase64Url(s) {
    const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
}
