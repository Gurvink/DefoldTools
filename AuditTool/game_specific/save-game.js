export const DEFOLD_TYPE = Symbol('defoldType');

const USERDATA_VECTOR3 = 0;
const USERDATA_VECTOR4 = 1;
const USERDATA_QUAT = 2;
const USERDATA_MATRIX4 = 3;
const USERDATA_HASH = 4;

const HASH_RE = /^0x[0-9a-f]{16}$/;

function tag(value, subtype) {
    Object.defineProperty(value, DEFOLD_TYPE, { value: subtype, enumerable: false });
    return value;
}

function openDefoldDb() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open('/data');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
    });
}

export async function getDefoldSaves() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open('/data');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('FILE_DATA', 'readonly');
            const store = tx.objectStore('FILE_DATA');
            const out = {};
            store.openCursor().onsuccess = (e) => {
                const cur = e.target.result;
                if (!cur) return resolve(out);
                if (cur.value.contents) {
                    try {
                        out[cur.key] = parseDefoldSave(cur.value.contents);
                    } catch (e) {
                        console.log('Failed to parse Defold save', cur.key);
                        out[cur.key] = cur.value.contents;
                    }
                }
                cur.continue();
            };
        };
    });
}

export async function getDefoldSaveSize(key) {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open('/data');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('FILE_DATA', 'readonly');
            const store = tx.objectStore('FILE_DATA');
            store.openCursor().onsuccess = (e) => {
                const cur = e.target.result;
                if (cur.value.contents) {
                    if(!key || cur.key === key){
                        resolve(cur.value.contents.byteLength);
                        return;
                    }
                }
                cur.continue();
            };
        };
    });
}


export function parseDefoldSave(data) {
    if (!ArrayBuffer.isView(data)) {
        data = new Uint8Array(Object.values(data));
    }

    const view = new DataView(
        data.buffer,
        data.byteOffset,
        data.byteLength
    );

    const decoder = new TextDecoder();
    let offset = 0;

    function readUint8() {
        return view.getUint8(offset++);
    }

    function readUint32() {
        const value = view.getUint32(offset, true);
        offset += 4;
        return value;
    }

    function readFloat32() {
        const value = view.getFloat32(offset, true);
        offset += 4;
        return value;
    }

    function readFloat64() {
        const value = view.getFloat64(offset, true);
        offset += 8;
        return value;
    }

    function readString() {
        const length = readUint32();

        const bytes = new Uint8Array(
            view.buffer,
            view.byteOffset + offset,
            length
        );

        offset += length;

        return decoder.decode(bytes);
    }

    function readHash() {
        const value = view.getBigUint64(offset, true);
        offset += 8;

        return "0x" + value.toString(16).padStart(16, "0");
    }

    function align() {
        offset = Math.ceil(offset / 4) * 4;
    }

    function readKey(type) {
        switch (type) {
            case 3:
                return readUint32();

            case 4:
                return readString();

            case 64:
                return -readUint32();

            default:
                throw new Error(`Unknown key type: ${type}`);
        }
    }

    function readUserdata() {
        const subtype = readUint8();

        align();

        switch (subtype) {
            case USERDATA_VECTOR3:
                return tag({
                    x: readFloat32(),
                    y: readFloat32(),
                    z: readFloat32()
                }, subtype);

            case USERDATA_VECTOR4:
            case USERDATA_QUAT:
                return tag({
                    x: readFloat32(),
                    y: readFloat32(),
                    z: readFloat32(),
                    w: readFloat32()
                }, subtype);

            case USERDATA_MATRIX4:
                return tag(Array.from(
                    { length: 16 },
                    () => readFloat32()
                ), subtype);

            case USERDATA_HASH:
                return readHash();

            default:
                throw new Error(
                    `Unknown userdata subtype: ${subtype}`
                );
        }
    }

    function readValue(type) {
        switch (type) {
            case 1:
                return readUint8() !== 0;

            case 3:
                align();
                return readFloat64();

            case 4:
                return readString();

            case 5:
                return readTable();

            case 7:
                return readUserdata();

            default:
                throw new Error(
                    `Unknown value type: ${type} at ${offset}`
                );
        }
    }

    function readTable() {
        const count = readUint32();
        const entries = [];

        for (let i = 0; i < count; i++) {
            const keyType = readUint8();
            const valueType = readUint8();

            const key = readKey(keyType);
            const value = readValue(valueType);

            entries.push([key, value]);
        }

        return Object.fromEntries(entries);
    }

    const magic = readUint32();

    if (magic !== 0x42544448) {
        throw new Error("Invalid Defold save file");
    }

    const version = readUint32();

    if (version !== 4) {
        throw new Error(`Unsupported version: ${version}`);
    }

    const result = readTable();

    if (offset !== view.byteLength) {
        console.warn("Not all bytes were decoded");
    }

    return result;
}


export async function writeDefoldSaves(key, save) {
    const db = await openDefoldDb();

    return new Promise((resolve, reject) => {
        const tx = db.transaction('FILE_DATA', 'readwrite');
        const store = tx.objectStore('FILE_DATA');

        const contents = ArrayBuffer.isView(save)
            ? new Uint8Array(save.buffer, save.byteOffset, save.byteLength)
            : serializeDefoldSave(save);

        const get = store.get(key);
        get.onsuccess = () => {
            const entry = get.result || { mode: 33206 };
            store.put({ ...entry, timestamp: new Date(), contents }, key);
        };

        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
        tx.onabort = () => { db.close(); reject(tx.error); };
    });
}

export async function deleteDefoldSave(key) {
    const db = await openDefoldDb();

    return new Promise((resolve, reject) => {
        const tx = db.transaction('FILE_DATA', 'readwrite');
        const store = tx.objectStore('FILE_DATA');
        store.delete(key);

        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
        tx.onabort = () => { db.close(); reject(tx.error); };
    })
}


// Inverse of parseDefoldSave.
export function serializeDefoldSave(table) {
    const encoder = new TextEncoder();
    let bytes = new Uint8Array(1024);
    let view = new DataView(bytes.buffer);
    let offset = 0;

    // The buffer only grows and starts zeroed, so alignment padding is always 0.
    function ensure(n) {
        if (offset + n <= bytes.length) return;
        let size = bytes.length * 2;
        while (size < offset + n) size *= 2;
        const next = new Uint8Array(size);
        next.set(bytes);
        bytes = next;
        view = new DataView(bytes.buffer);
    }

    function writeUint8(value) {
        ensure(1);
        view.setUint8(offset++, value);
    }

    function writeUint32(value) {
        ensure(4);
        view.setUint32(offset, value, true);
        offset += 4;
    }

    function writeFloat32(value) {
        ensure(4);
        view.setFloat32(offset, value, true);
        offset += 4;
    }

    function writeFloat64(value) {
        ensure(8);
        view.setFloat64(offset, value, true);
        offset += 8;
    }

    function writeString(value) {
        const encoded = encoder.encode(value);
        writeUint32(encoded.length);
        ensure(encoded.length);
        bytes.set(encoded, offset);
        offset += encoded.length;
    }

    function writeHash(value) {
        ensure(8);
        view.setBigUint64(offset, BigInt(value), true);
        offset += 8;
    }

    function align() {
        const aligned = Math.ceil(offset / 4) * 4;
        ensure(aligned - offset);
        offset = aligned;
    }

    // Object keys are always strings in JS, so integer-looking keys are
    // written as Lua number keys (as they were read).
    function keyType(key) {
        if (/^(0|[1-9]\d*)$/.test(key) && Number(key) <= 0xFFFFFFFF) return 3;
        if (/^-[1-9]\d*$/.test(key) && -Number(key) <= 0xFFFFFFFF) return 64;
        return 4;
    }

    function writeKey(type, key) {
        switch (type) {
            case 3:
                return writeUint32(Number(key));
            case 64:
                return writeUint32(-Number(key));
            case 4:
                return writeString(key);
        }
    }

    function userdataSubtype(value) {
        if (typeof value === 'string') {
            return HASH_RE.test(value) ? USERDATA_HASH : undefined;
        }
        if (value[DEFOLD_TYPE] !== undefined) return value[DEFOLD_TYPE];

        // Fallback for data that lost its tag (e.g. went through JSON).
        if (Array.isArray(value)) return USERDATA_MATRIX4;
        const keys = Object.keys(value).sort().join(',');
        if (keys === 'x,y,z') return USERDATA_VECTOR3;
        if (keys === 'w,x,y,z') return USERDATA_VECTOR4;
        return undefined;
    }

    function valueType(value) {
        switch (typeof value) {
            case 'boolean':
                return 1;
            case 'number':
                return 3;
            case 'string':
                return userdataSubtype(value) !== undefined ? 7 : 4;
            case 'object':
                if (value === null) break;
                return userdataSubtype(value) !== undefined ? 7 : 5;
        }
        throw new Error(`Cannot serialize value: ${value}`);
    }

    function writeUserdata(value) {
        const subtype = userdataSubtype(value);
        writeUint8(subtype);
        align();

        switch (subtype) {
            case USERDATA_VECTOR3:
                writeFloat32(value.x);
                writeFloat32(value.y);
                writeFloat32(value.z);
                return;

            case USERDATA_VECTOR4:
            case USERDATA_QUAT:
                writeFloat32(value.x);
                writeFloat32(value.y);
                writeFloat32(value.z);
                writeFloat32(value.w);
                return;

            case USERDATA_MATRIX4:
                for (let i = 0; i < 16; i++) writeFloat32(value[i]);
                return;

            case USERDATA_HASH:
                writeHash(value);
                return;
        }
    }

    function writeValue(type, value) {
        switch (type) {
            case 1:
                return writeUint8(value ? 1 : 0);
            case 3:
                align();
                return writeFloat64(value);
            case 4:
                return writeString(value);
            case 5:
                return writeTable(value);
            case 7:
                return writeUserdata(value);
        }
    }

    function writeTable(obj) {
        const entries = Object.entries(obj).filter(([, v]) => v !== undefined);
        writeUint32(entries.length);

        for (const [key, value] of entries) {
            const kType = keyType(key);
            const vType = valueType(value);

            writeUint8(kType);
            writeUint8(vType);
            writeKey(kType, key);
            writeValue(vType, value);
        }
    }

    writeUint32(0x42544448);
    writeUint32(4);
    writeTable(table);

    return bytes.slice(0, offset);
}