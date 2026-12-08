// Stores dropped builds on the server and serves them under /game/<id>/.
// Used when the page is opened over plain http from another machine: browsers only allow
// the service worker (which normally serves dropped builds) on https or localhost.
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');

const BUILDS_DIR = path.join(os.tmpdir(), 'audit-tool-builds');
const ID_RE = /^[a-f0-9]{32}$/;
const MAX_FILE_BYTES = 1024 ** 3;          // 1 GB per file
const MAX_TOTAL_BYTES = 5 * 1024 ** 3;     // 5 GB for all stored builds together
const MAX_AGE_MS = 24 * 60 * 60 * 1000;    // builds are removed after a day

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.wasm': 'application/wasm',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.webp': 'image/webp',
    '.txt': 'text/plain; charset=utf-8',
    '.xml': 'application/xml',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
};

let usedBytes = 0;
const ready = start();

async function start() {
    await fsp.mkdir(BUILDS_DIR, { recursive: true });
    await removeOldBuilds();
    usedBytes = await dirSize(BUILDS_DIR);
    setInterval(() => removeOldBuilds().catch(() => {}), 60 * 60 * 1000).unref();
}

function parse(req) {
    let pathname;
    try {
        pathname = new URL(req.url, 'http://localhost').pathname;
    } catch {
        return null;
    }
    if (pathname === '/api/builds') return { kind: 'probe' };
    let m = pathname.match(/^\/api\/builds\/([^/]+)(?:\/(.*))?$/);
    if (m) return { kind: 'api', id: m[1], file: m[2] || '' };
    m = pathname.match(/^\/game\/([a-f0-9]{32})\/(.*)$/);
    if (m) return { kind: 'serve', id: m[1], file: m[2] || 'index.html' };
    return null;
}

function isBuildsRequest(req) {
    return parse(req) !== null;
}

async function handleBuildsRequest(req, res) {
    const send = (status, body) => {
        res.writeHead(status, { 'Content-Type': 'application/json', 'X-Audit-Builds': '1', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(body));
    };

    try {
        await ready;
        const route = parse(req);
        if (route.kind === 'probe') return send(200, { ok: true });
        if (!ID_RE.test(route.id)) return send(400, { error: 'Invalid build id.' });

        if (route.kind === 'serve') {
            if (!['GET', 'HEAD'].includes(req.method)) return send(405, { error: 'Use GET.' });
            return serveFile(req, res, route.id, route.file);
        }

        if (req.method === 'DELETE' && !route.file) {
            await removeBuild(route.id);
            return send(200, { ok: true });
        }
        if (req.method === 'PUT' && route.file) {
            const file = resolveFile(route.id, route.file);
            if (!file) return send(400, { error: 'Invalid file path.' });
            await saveFile(req, file);
            return send(200, { ok: true });
        }
        send(405, { error: 'Use PUT /api/builds/<id>/<path> or DELETE /api/builds/<id>.' });
    } catch (err) {
        send(err.status || 500, { error: err.message });
    }
}

// Maps a URL path inside a build to a file on disk, refusing anything outside the build folder.
function resolveFile(id, urlPath) {
    let parts;
    try {
        parts = urlPath.split('/').map(decodeURIComponent);
    } catch {
        return null;
    }
    if (!parts.length || parts.some(p => !p || p === '.' || p === '..' || /[\\:\0]/.test(p))) return null;
    const root = path.join(BUILDS_DIR, id);
    const file = path.join(root, ...parts);
    return file.startsWith(root + path.sep) ? file : null;
}

async function saveFile(req, file) {
    const declared = Number(req.headers['content-length']);
    if (declared > MAX_FILE_BYTES) throw httpError(413, 'File is too large (over 1 GB).');
    if (usedBytes + (declared || 0) > MAX_TOTAL_BYTES) {
        throw httpError(507, 'The server has no room for more builds right now. Try again later, or remove builds from Recent.');
    }

    await fsp.mkdir(path.dirname(file), { recursive: true });
    const old = await fsp.stat(file).then(s => s.size, () => 0);
    const tmp = `${file}.${process.pid}.${Date.now()}.part`;
    let written = 0;

    await new Promise((resolve, reject) => {
        const out = fs.createWriteStream(tmp);
        const fail = err => { out.destroy(); req.destroy(); reject(err); };
        req.on('data', chunk => {
            written += chunk.length;
            if (written > MAX_FILE_BYTES) fail(httpError(413, 'File is too large (over 1 GB).'));
            else if (usedBytes + written > MAX_TOTAL_BYTES) fail(httpError(507, 'The server has no room for more builds right now.'));
        });
        req.on('error', fail);
        out.on('error', fail);
        out.on('finish', resolve);
        req.pipe(out);
    }).catch(async err => {
        await fsp.rm(tmp, { force: true });
        throw err;
    });

    await fsp.rename(tmp, file);
    usedBytes += written - old;
}

async function serveFile(req, res, id, urlPath) {
    let file = resolveFile(id, urlPath.endsWith('/') ? urlPath + 'index.html' : urlPath);
    let stat = file && await fsp.stat(file).catch(() => null);
    if (stat?.isDirectory()) {
        file = path.join(file, 'index.html');
        stat = await fsp.stat(file).catch(() => null);
    }
    if (!stat?.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end(`Not found in dropped build: /${urlPath}`);
    }
    res.writeHead(200, {
        'Content-Type': MIME_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Content-Length': stat.size,
        'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

async function removeBuild(id) {
    const dir = path.join(BUILDS_DIR, id);
    const size = await dirSize(dir);
    await fsp.rm(dir, { recursive: true, force: true });
    usedBytes = Math.max(0, usedBytes - size);
}

async function removeOldBuilds() {
    const entries = await fsp.readdir(BUILDS_DIR, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
        if (!entry.isDirectory() || !ID_RE.test(entry.name)) continue;
        const stat = await fsp.stat(path.join(BUILDS_DIR, entry.name)).catch(() => null);
        if (stat && Date.now() - stat.mtimeMs > MAX_AGE_MS) await removeBuild(entry.name);
    }
}

async function dirSize(dir) {
    const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
    let total = 0;
    for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) total += await dirSize(full);
        else total += await fsp.stat(full).then(s => s.size, () => 0);
    }
    return total;
}

function httpError(status, message) {
    return Object.assign(new Error(message), { status });
}

module.exports = { isBuildsRequest, handleBuildsRequest };
