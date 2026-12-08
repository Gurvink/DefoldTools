const path = require('path');
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const zlib = require('zlib');
const { pipeline } = require('stream');

const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 30000;

const PRIVATE = new net.BlockList();
[
    ['0.0.0.0', 8], 
    ['10.0.0.0', 8], 
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24], 
    ['192.168.0.0', 16], 
    ['198.18.0.0', 15], 
    ['224.0.0.0', 3],
].forEach(([ip, bits]) => PRIVATE.addSubnet(ip, bits, 'ipv4'));
[
    ['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2002::', 16],
].forEach(([ip, bits]) => PRIVATE.addSubnet(ip, bits, 'ipv6'));

const REMOTE_AGENTS = {
    'http:': new http.Agent({ keepAlive: true, lookup: safeLookup }),
    'https:': new https.Agent({ keepAlive: true, lookup: safeLookup }),
};

function isPrivateAddress(address) {
    const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (mapped) address = mapped[1];
    const family = net.isIP(address);
    if (!family) return true;
    return PRIVATE.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

// The person sits at this machine. Behind a reverse proxy every request comes from loopback,
// so a forwarding header means the request really came from elsewhere.
function isLocalClient(req) {
    return LOOPBACK.includes(req.socket.remoteAddress) &&
        !req.headers['x-forwarded-for'] && !req.headers['forwarded'] && !req.headers['x-real-ip'];
}

const REMOTE_GAME_PREFIX = '/game/remote/';

function isProxyRequest(req) {
    try {
        return new URL(req.url, 'http://localhost').pathname === '/proxy' || req.url.startsWith(REMOTE_GAME_PREFIX);
    } catch {
        return false;
    }
}

function handleProxyRequest(req, res) {
    if (req.url.startsWith(REMOTE_GAME_PREFIX)) return handleRemoteGame(req, res);

    let url;
    try {
        url = new URL(new URL(req.url, 'http://localhost').searchParams.get('url'));
    } catch {
        return sendText(res, 400, 'Missing or invalid ?url=');
    }
    return forward(req, res, url, false);
}

// game/remote/<base64url of the game's folder URL>/<path inside it>: the server-side twin of the
// same route in sw.js, for browsers where the service worker cannot run (plain http, not localhost).
function handleRemoteGame(req, res) {
    const rest = req.url.slice(REMOTE_GAME_PREFIX.length);
    const slash = rest.indexOf('/');
    let url;
    try {
        const base = Buffer.from(slash < 0 ? rest : rest.slice(0, slash), 'base64url').toString('utf8');
        url = new URL(slash < 0 ? '' : rest.slice(slash + 1), base);
    } catch {
        return sendText(res, 400, 'Bad remote game URL');
    }
    return forward(req, res, url, true);
}

async function forward(req, res, url, injectBridge) {
    if (!['http:', 'https:'].includes(url.protocol)) return sendText(res, 400, 'Only http(s) URLs can be proxied.');

    try {
        const headers = { 'Accept-Encoding': 'gzip, deflate, br' };
        if (req.headers['user-agent']) headers['User-Agent'] = req.headers['user-agent'];
        if (req.headers['content-type']) headers['Content-Type'] = req.headers['content-type'];
        const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await readBody(req);

        const { upstream, finalUrl } = await request(url, req.method, headers, body, !isLocalClient(req));

        let type = upstream.headers['content-type'] || 'application/octet-stream';
        if (path.extname(finalUrl.pathname).toLowerCase() === '.wasm') type = 'application/wasm';
        const decoder = decoderFor(upstream.headers['content-encoding']);
        const source = decoder ? upstream.pipe(decoder) : upstream;

        if (injectBridge && type.includes('text/html')) {
            const html = addBridgeTag((await readBody(source)).toString('utf8'));
            res.writeHead(upstream.statusCode, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            return res.end(html);
        }

        res.writeHead(upstream.statusCode, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Audit-Proxy': '1' });
        pipeline(source, res, err => { if (err) res.destroy(); });
    } catch (err) {
        sendText(res, err.code === 'EPRIVATE' ? 403 : 502, `Could not reach ${url.href}: ${err.message}`);
    }
}

function addBridgeTag(html) {
    const tag = '<script src="/bridge.js"></script>';
    const head = html.match(/<head[^>]*>/i);
    if (head) return html.replace(head[0], head[0] + tag);
    return tag + html;
}

function sendText(res, status, text) {
    if (res.headersSent) return res.destroy();
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Audit-Proxy': '1' });
    res.end(text);
}

function request(url, method, headers, body, blockPrivate, redirectsLeft = MAX_REDIRECTS) {
    return new Promise((resolve, reject) => {
        const host = url.hostname.replace(/^\[|\]$/g, '');
        if (blockPrivate && net.isIP(host) && isPrivateAddress(host)) return reject(privateError(url.hostname));

        const lib = url.protocol === 'https:' ? https : http;
        const options = blockPrivate ? { method, headers, agent: REMOTE_AGENTS[url.protocol], lookup: safeLookup } : { method, headers };
        const req = lib.request(url, options, upstream => {
            const location = upstream.headers.location;
            if (![301, 302, 303, 307, 308].includes(upstream.statusCode) || !location) {
                return resolve({ upstream, finalUrl: url });
            }
            upstream.resume();
            if (redirectsLeft <= 0) return reject(new Error('too many redirects'));

            let next;
            try { next = new URL(location, url); } catch { return reject(new Error(`bad redirect to ${location}`)); }
            if (!['http:', 'https:'].includes(next.protocol)) return reject(new Error(`redirect to ${next.protocol} is not allowed`));

            const keepMethod = [307, 308].includes(upstream.statusCode) || (upstream.statusCode !== 303 && method === 'GET');
            const nextHeaders = { ...headers };
            if (!keepMethod) delete nextHeaders['Content-Type'];
            resolve(request(next, keepMethod ? method : 'GET', nextHeaders, keepMethod ? body : undefined, blockPrivate, redirectsLeft - 1));
        });
        req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error('timed out')));
        req.on('error', err => reject(err.code === 'EPRIVATE' ? err : new Error(err.cause?.message || err.message)));
        req.end(body);
    });
}

// Checks the address the name resolves to at connect time, so DNS tricks cannot reach the private network.
function safeLookup(hostname, options, callback) {
    dns.lookup(hostname, options, (err, address, family) => {
        if (err) return callback(err);
        const list = Array.isArray(address) ? address : [{ address, family }];
        if (list.some(a => isPrivateAddress(a.address))) return callback(privateError(hostname));
        callback(null, address, family);
    });
}

function privateError(hostname) {
    return Object.assign(
        new Error(`${hostname} is a private or local address. Only the computer running the Audit Tool can open those.`),
        { code: 'EPRIVATE' },
    );
}

function decoderFor(encoding) {
    switch ((encoding || '').trim().toLowerCase()) {
        case 'gzip': case 'x-gzip': return zlib.createGunzip();
        case 'deflate': return zlib.createInflate();
        case 'br': return zlib.createBrotliDecompress();
        default: return null;
    }
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}

module.exports = { isProxyRequest, handleProxyRequest };
