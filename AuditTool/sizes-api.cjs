const fs = require('fs/promises');
const path = require('path');

const SIZES_FILE = path.join(__dirname, 'panels', 'sizes.json');
const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const MAX_PIXELS = 10000;

function isSizesRequest(req) {
    try {
        return new URL(req.url, 'http://localhost').pathname === '/api/sizes';
    } catch {
        return false;
    }
}

async function handleSizesRequest(req, res) {
    const send = (status, body) => {
        res.writeHead(status, { 'Content-Type': 'application/json', 'X-Audit-Sizes': '1' });
        res.end(JSON.stringify(body));
    };

    if (!LOOPBACK.includes(req.socket.remoteAddress)) return send(403, { error: 'Only available from this machine.' });
    if (req.method !== 'POST') return send(405, { error: 'Use POST.' });

    let entry;
    try {
        const body = JSON.parse(await readBody(req));
        const width = Number(body.width);
        const height = Number(body.height);
        const valid = n => Number.isInteger(n) && n > 0 && n <= MAX_PIXELS;
        if (!valid(width) || !valid(height)) throw new Error(`Width and height must be whole numbers between 1 and ${MAX_PIXELS}.`);
        const name = String(body.name || '').trim().slice(0, 80) || `${width}×${height}`;
        entry = { name, width, height };
    } catch (err) {
        return send(400, { error: err.message });
    }

    try {
        const text = await fs.readFile(SIZES_FILE, 'utf8');
        const list = JSON.parse(text);
        if (!Array.isArray(list)) throw new Error('sizes.json is not a list.');
        if (list.some(s => s && s.name === entry.name)) return send(409, { error: `"${entry.name}" already exists.` });

        await fs.writeFile(SIZES_FILE, appendEntry(text, list, entry), 'utf8');
        send(200, entry);
    } catch (err) {
        send(500, { error: `Could not update sizes.json: ${err.message}` });
    }
}

function appendEntry(text, list, entry) {
    const line = `  { "name": ${JSON.stringify(entry.name)}, "width": ${entry.width}, "height": ${entry.height} }`;
    const lastBrace = text.lastIndexOf('}');
    if (!list.length || lastBrace < 0) return `[\n${line}\n]\n`;
    return text.slice(0, lastBrace + 1) + ',\n' + line + text.slice(lastBrace + 1);
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
    });
}

module.exports = { isSizesRequest, handleSizesRequest };
