// @ts-check
// Reads and rewrites the tarball that npm pack writes (gzipped ustar, every path under package/).
// The repository's package.json keeps "private": true, so a plain npm publish refuses. liftPrivate
// removes "private" from the packed copy's package.json alone: it rewrites that one entry in the
// tarball's bytes and leaves every other entry, and every file on disk, as it was.
// It imports only Node's own modules, so the publish job can run it with no npm ci.

import { gunzipSync, gzipSync } from 'node:zlib';

const BLOCK = 512;
const MANIFEST = 'package/package.json';

/**
 * @typedef {object} TarEntry
 * @property {string} name the entry's path, from its header or a pax header before it
 * @property {string} type the header's type flag: 0 for a file, x for a pax header, and so on
 * @property {Buffer} header the raw 512-byte header
 * @property {Buffer} data the entry's content, without padding
 * @property {Record<string, string>} pax the pax records that apply to this entry
 */

/**
 * @param {Buffer} block
 * @param {number} start
 * @param {number} length
 */
function text(block, start, length) {
    const raw = block.subarray(start, start + length);
    const end = raw.indexOf(0);

    return raw.subarray(0, end === -1 ? length : end).toString('utf8');
}

/**
 * @param {Buffer} block
 * @param {number} start
 * @param {number} length
 */
function octal(block, start, length) {
    if (block[start] & 0x80) {
        throw new Error('The tarball has a base-256 number in a header, which this reader does not handle.');
    }

    const digits = text(block, start, length).trim();

    return digits === '' ? 0 : parseInt(digits, 8);
}

/** @param {Buffer} block */
function checksum(block) {
    let sum = 0;

    for (let i = 0; i < BLOCK; i++) {
        sum += i >= 148 && i < 156 ? 0x20 : block[i];
    }

    return sum;
}

/** @param {number} length */
function padding(length) {
    return Buffer.alloc((BLOCK - (length % BLOCK)) % BLOCK);
}

/**
 * Pax records: lines of "<length> <key>=<value>\n".
 * @param {Buffer} data
 * @returns {Record<string, string>}
 */
function paxRecords(data) {
    /** @type {Record<string, string>} */
    const records = {};

    for (let offset = 0; offset < data.length; ) {
        const space = data.indexOf(0x20, offset);
        const length = Number(data.subarray(offset, space).toString('latin1'));

        if (space === -1 || !Number.isInteger(length) || length <= 0) {
            throw new Error('The tarball has a pax header this reader cannot parse.');
        }

        const record = data.subarray(space + 1, offset + length - 1).toString('utf8');
        const equals = record.indexOf('=');

        records[record.slice(0, equals)] = record.slice(equals + 1);
        offset += length;
    }

    return records;
}

/**
 * Splits an uncompressed tar archive into its entries, up to the end-of-archive blocks.
 * @param {Buffer} tar
 * @returns {TarEntry[]}
 */
function readTar(tar) {
    /** @type {TarEntry[]} */
    const entries = [];
    /** @type {Record<string, string>} */
    let pending = {};

    for (let offset = 0; offset + BLOCK <= tar.length; ) {
        const header = tar.subarray(offset, offset + BLOCK);

        if (header.every((byte) => byte === 0)) {
            break;
        }

        if (octal(header, 148, 8) !== checksum(header)) {
            throw new Error(`The tarball has a header with a wrong checksum at byte ${offset}.`);
        }

        const size = octal(header, 124, 12);
        const type = header[156] === 0 ? '0' : String.fromCharCode(header[156]);
        const ustar = header.subarray(257, 263).equals(Buffer.from('ustar\0', 'latin1'));
        const prefix = ustar ? text(header, 345, 155) : '';
        const base = text(header, 0, 100);
        const data = tar.subarray(offset + BLOCK, offset + BLOCK + size);

        if (data.length !== size) {
            throw new Error('The tarball ends inside an entry.');
        }

        const pax = pending;

        entries.push({ name: pax.path ?? (prefix ? `${prefix}/${base}` : base), type, header, data, pax });
        pending = type === 'x' ? paxRecords(data) : {};
        offset += BLOCK + size + padding(size).length;
    }

    return entries;
}

/** @param {string} type */
function isFile(type) {
    return type === '0' || type === '7';
}

/**
 * @param {TarEntry[]} entries
 * @returns {TarEntry}
 */
function manifestOf(entries) {
    const manifests = entries.filter((entry) => entry.name === MANIFEST && isFile(entry.type));

    if (manifests.length !== 1) {
        throw new Error(`The tarball must hold one ${MANIFEST}, and it holds ${manifests.length}.`);
    }

    return manifests[0];
}

/**
 * A copy of a header with a new size, and the checksum that goes with it.
 * @param {Buffer} header
 * @param {number} size
 */
function resized(header, size) {
    const copy = Buffer.from(header);

    copy.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 12, 'latin1');
    copy.write(`${checksum(copy).toString(8).padStart(6, '0')}\0 `, 148, 8, 'latin1');

    return copy;
}

/**
 * The package.json packed in a tarball from npm pack.
 * @param {Buffer} tgz
 * @returns {Record<string, unknown>}
 */
export function readPackedManifest(tgz) {
    return JSON.parse(manifestOf(readTar(gunzipSync(tgz))).data.toString('utf8'));
}

/**
 * A copy of the tarball whose package.json has no "private" field. Every other entry is copied
 * byte for byte; the package.json is written as npm writes it, two spaces and a final newline.
 * @param {Buffer} tgz
 * @returns {Buffer}
 */
export function liftPrivate(tgz) {
    const entries = readTar(gunzipSync(tgz));
    const manifest = manifestOf(entries);

    if ('size' in manifest.pax) {
        throw new Error(`A pax header sets the size of ${MANIFEST}, which liftPrivate would have to rewrite.`);
    }

    const json = JSON.parse(manifest.data.toString('utf8'));

    delete json.private;

    const data = Buffer.from(`${JSON.stringify(json, null, 2)}\n`, 'utf8');
    const blocks = entries.flatMap((entry) =>
        entry === manifest
            ? [resized(entry.header, data.length), data, padding(data.length)]
            : [entry.header, entry.data, padding(entry.data.length)],
    );

    return gzipSync(Buffer.concat([...blocks, Buffer.alloc(BLOCK * 2)]), { level: 9 });
}
