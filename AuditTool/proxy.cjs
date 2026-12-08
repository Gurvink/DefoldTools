const path = require('path');

const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];

function isProxyRequest(req) {
    try {
        return new URL(req.url, 'http://localhost').pathname === '/proxy';
    } catch {
        return false;
    }
}

async function handleProxyRequest(req, res) {
    const sendText = (status, text) => {
        res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Audit-Proxy': '1' });
        res.end(text);
    };

    if (!LOOPBACK.includes(req.socket.remoteAddress)) {
        return sendText(403, 'The proxy is only available from this machine. Open the tool via http://localhost.');
    }
    let url;
    try {
        url = new URL(new URL(req.url, 'http://localhost').searchParams.get('url'));
    } catch {
        return sendText(400, 'Missing or invalid ?url=');
    }
    if (!['http:', 'https:'].includes(url.protocol)) return sendText(400, 'Only http(s) URLs can be proxied.');

    try {
        const headers = {};
        if (req.headers['user-agent']) headers['User-Agent'] = req.headers['user-agent'];
        if (req.headers['content-type']) headers['Content-Type'] = req.headers['content-type'];
        const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await readBody(req);

        const upstream = await fetch(url, { method: req.method, headers, body, redirect: 'follow' });
        const data = Buffer.from(await upstream.arrayBuffer());

        let type = upstream.headers.get('content-type') || 'application/octet-stream';
        if (path.extname(url.pathname).toLowerCase() === '.wasm') type = 'application/wasm';
        res.writeHead(upstream.status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Audit-Proxy': '1' });
        res.end(data);
    } catch (err) {
        sendText(502, `Could not reach ${url.href}: ${err.cause?.message || err.message}`);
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
