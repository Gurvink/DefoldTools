const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { isProxyRequest, handleProxyRequest } = require('./proxy.js');
const { isSizesRequest, handleSizesRequest } = require('./sizes-api.js');
const { isBuildsRequest, handleBuildsRequest } = require('./builds-api.js');

const PORT = Number(process.argv[2] || process.env.PORT || 8080);
const ROOT = __dirname;
// Optional https: set HTTPS_KEY and HTTPS_CERT to PEM files. Plain http works from other
// machines too; there the server stores and serves dropped builds instead of the service worker.
const TLS = process.env.HTTPS_KEY && process.env.HTTPS_CERT
    ? { key: fs.readFileSync(process.env.HTTPS_KEY), cert: fs.readFileSync(process.env.HTTPS_CERT) }
    : null;

const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.wasm': 'application/wasm',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
};

function handle(req, res) {
    if (isProxyRequest(req)) {
        handleProxyRequest(req, res);
        return;
    }
    if (isSizesRequest(req)) {
        handleSizesRequest(req, res);
        return;
    }
    if (isBuildsRequest(req)) {
        handleBuildsRequest(req, res);
        return;
    }

    let pathname;
    try {
        pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
        res.writeHead(400).end('Bad request');
        return;
    }

    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = path.join(ROOT, pathname);
    if (!file.startsWith(ROOT + path.sep)) {
        res.writeHead(403).end('Forbidden');
        return;
    }

    fs.readFile(file, (err, data) => {
        if (err) {
            res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
            return;
        }
        res.writeHead(200, {
            'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
            'Cache-Control': 'no-cache',
        });
        res.end(data);
    });
}

const server = TLS ? https.createServer(TLS, handle) : http.createServer(handle);
server.listen(PORT, () => {
    const scheme = TLS ? 'https' : 'http';
    console.log(`Audit Tool running at ${scheme}://localhost:${PORT}`);
    const addresses = Object.values(os.networkInterfaces()).flat()
        .filter(a => a && a.family === 'IPv4' && !a.internal)
        .map(a => `${scheme}://${a.address}:${PORT}`);
    if (addresses.length) console.log(`From other machines: ${addresses.join('  ')}`);
});