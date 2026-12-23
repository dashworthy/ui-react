// @ts-check
// Reads the tarball that npm pack wrote strictly, and builds the one that is published from what
// it read. The repository's package.json keeps "private": true, so a plain npm publish refuses.
//
// The build that packed the tarball ran dependency code, so the tarball is checked before npm
// sees it:
// - Only files, folders and pax headers that set a path or a time are allowed: no links, no GNU
//   long names, no global pax headers, nothing after the end of the archive.
// - Every name is a plain path under package/, each one once, whatever its case: no ./, no //, no
//   .., so tar cannot read another package.json than the one checked here.
// - The packed package.json, without "private", must be package.json from git without "private",
//   byte for byte, as expectedManifest writes it. So its name, version and publishConfig are the
//   ones in git.
// canonicalRelease then writes a new archive, plain ustar, from the entries it read, with that
// package.json, and that is what npm publishes. Only the content of dist/ rests on the build.
//
// It imports only Node's own modules, so it runs where no npm ci has run.

import { gunzipSync, gzipSync } from 'node:zlib';

const BLOCK = 512;
const MANIFEST = 'package/package.json';
const PAX_KEYS = new Set(['path', 'mtime', 'atime', 'ctime']);
const SEGMENT = /^[A-Za-z0-9._@+~-]+$/;
const USTAR = Buffer.from('ustar\u000000', 'latin1');

/** A reason not to publish, worded as what to do about it. */
export class ReleaseRefusal extends Error {
    name = 'ReleaseRefusal';
}

/**
 * @typedef {object} TarEntry
 * @property {string} name the entry's path, from its header or the pax header before it
 * @property {'0' | '5'} type 0 for a file, 5 for a folder
 * @property {number} mode the permission bits
 * @property {number} mtime seconds since 1970
 * @property {Buffer} data the entry's content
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
    const digits = text(block, start, length).trim();

    if (!/^[0-7]*$/.test(digits)) {
        throw new ReleaseRefusal(`Pack the release with npm pack, as the tarball has a header number that is not octal at byte ${start}.`);
    }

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
 * Pax records: lines of "<length> <key>=<value>\n". Only a path and times are allowed.
 * @param {Buffer} data
 * @returns {Record<string, string>}
 */
function paxRecords(data) {
    /** @type {Record<string, string>} */
    const records = {};

    for (let offset = 0; offset < data.length; ) {
        const space = data.indexOf(0x20, offset);
        const length = Number(data.subarray(offset, space).toString('latin1'));

        if (space === -1 || !Number.isInteger(length) || length <= 0 || offset + length > data.length || data[offset + length - 1] !== 0x0a) {
            throw new ReleaseRefusal('Pack the release with npm pack, as the tarball has a pax header that cannot be read.');
        }

        const record = data.subarray(space + 1, offset + length - 1).toString('utf8');
        const equals = record.indexOf('=');
        const key = record.slice(0, equals);

        if (equals <= 0 || !PAX_KEYS.has(key)) {
            throw new ReleaseRefusal(`Pack the release with npm pack, as the tarball has a pax header that sets ${JSON.stringify(key)}, not only a path or a time.`);
        }

        records[key] = record.slice(equals + 1);
        offset += length;
    }

    return records;
}

/**
 * The entry's path without a folder's final slash, refused unless it is a plain path under package/.
 * @param {string} name
 * @param {'0' | '5'} type
 */
function plainPath(name, type) {
    const path = type === '5' && name.endsWith('/') ? name.slice(0, -1) : name;
    const segments = path.split('/');

    if (segments.length < 2 || segments[0] !== 'package' || !segments.every((segment) => SEGMENT.test(segment) && segment !== '.' && segment !== '..')) {
        throw new ReleaseRefusal(`Pack the release with npm pack, as the tarball has an entry named ${JSON.stringify(name)}, not a plain path under package/.`);
    }

    return path;
}

/**
 * Reads an uncompressed tar archive strictly: files and folders, each named once, then zero blocks.
 * @param {Buffer} tar
 * @returns {TarEntry[]}
 */
function readStrictTar(tar) {
    /** @type {TarEntry[]} */
    const entries = [];
    /** @type {Map<string, '0' | '5'>} every path so far, in lower case, and its type */
    const seen = new Map();
    /** @type {Set<string>} every folder a path so far is inside, in lower case */
    const folders = new Set();
    /** @type {Record<string, string> | null} */
    let pax = null;
    let offset = 0;

    for (; offset + BLOCK <= tar.length; ) {
        const header = tar.subarray(offset, offset + BLOCK);

        if (header.every((byte) => byte === 0)) {
            break;
        }

        if (octal(header, 148, 8) !== checksum(header)) {
            throw new ReleaseRefusal(`Pack the release with npm pack, as the tarball has a header with a wrong checksum at byte ${offset}.`);
        }

        if (!header.subarray(257, 265).equals(USTAR)) {
            throw new ReleaseRefusal(`Pack the release with npm pack, as the tarball has a header at byte ${offset} that is not POSIX ustar.`);
        }

        const type = String.fromCharCode(header[156]);
        const size = octal(header, 124, 12);
        const data = tar.subarray(offset + BLOCK, offset + BLOCK + size);

        if (data.length !== size) {
            throw new ReleaseRefusal('Pack the release with npm pack, as the tarball ends inside an entry.');
        }

        offset += BLOCK + size + padding(size).length;

        if (type === 'x') {
            if (pax) {
                throw new ReleaseRefusal('Pack the release with npm pack, as the tarball has two pax headers in a row.');
            }

            pax = paxRecords(data);
            continue;
        }

        if (type !== '0' && type !== '5') {
            throw new ReleaseRefusal(`Pack the release with npm pack, as the tarball has an entry of type ${JSON.stringify(type)}, and a release holds only files and folders.`);
        }

        if (text(header, 157, 100) !== '') {
            throw new ReleaseRefusal('Pack the release with npm pack, as the tarball has a file or folder with a link name.');
        }

        if (type === '5' && size !== 0) {
            throw new ReleaseRefusal('Pack the release with npm pack, as the tarball has a folder with content.');
        }

        const prefix = text(header, 345, 155);
        const base = text(header, 0, 100);
        const name = pax?.path ?? (prefix ? `${prefix}/${base}` : base);
        const path = plainPath(name, type);
        const key = path.toLowerCase();
        const parents = key.split('/').slice(1, -1).map((_, i, rest) => ['package', ...rest.slice(0, i + 1)].join('/'));

        if (seen.has(key) || parents.some((parent) => seen.get(parent) === '0') || (type === '0' && folders.has(key))) {
            throw new ReleaseRefusal(`Pack the release with npm pack, as the tarball has ${JSON.stringify(name)} more than once, or as both a file and a folder.`);
        }

        seen.set(key, type);
        parents.forEach((parent) => folders.add(parent));
        entries.push({ name: path, type, mode: octal(header, 100, 8) & 0o777, mtime: octal(header, 136, 12), data: Buffer.from(data) });
        pax = null;
    }

    if (pax) {
        throw new ReleaseRefusal('Pack the release with npm pack, as the tarball ends with a pax header that applies to no entry.');
    }

    const end = tar.subarray(offset);

    if (end.length < BLOCK * 2 || !end.every((byte) => byte === 0)) {
        throw new ReleaseRefusal('Pack the release with npm pack, as the tarball has something other than the two zero blocks after its last entry.');
    }

    return entries;
}

/**
 * A ustar header for a file or folder, with no owner, no link and no pax header.
 * @param {TarEntry} entry
 */
function header(entry) {
    const block = Buffer.alloc(BLOCK);
    const name = entry.type === '5' ? `${entry.name}/` : entry.name;
    const split = name.length <= 100 ? -1 : name.lastIndexOf('/', Math.min(155, name.length - 2));

    if (name.length > 100 && (split <= 0 || name.length - split - 1 > 100)) {
        throw new ReleaseRefusal(`Shorten the path ${name}, as it does not fit a ustar header.`);
    }

    /** @param {number} value @param {number} start @param {number} length */
    const number = (value, start, length) => block.write(`${value.toString(8).padStart(length - 1, '0')}\0`, start, length, 'latin1');

    block.write(split === -1 ? name : name.slice(split + 1), 0, 100, 'utf8');
    number(entry.mode, 100, 8);
    number(0, 108, 8);
    number(0, 116, 8);
    number(entry.data.length, 124, 12);
    number(entry.mtime, 136, 12);
    block.write(entry.type, 156, 1, 'latin1');
    USTAR.copy(block, 257);

    if (split !== -1) {
        block.write(name.slice(0, split), 345, 155, 'utf8');
    }

    block.write(`${checksum(block).toString(8).padStart(6, '0')}\0 `, 148, 8, 'latin1');

    return block;
}

/**
 * The packed package.json a release must have: package.json from git, without "private", as two-space
 * JSON with a final newline.
 * @param {string} packageJson
 */
export function expectedManifest(packageJson) {
    const json = JSON.parse(packageJson);

    delete json.private;

    return `${JSON.stringify(json, null, 2)}\n`;
}

/**
 * Reads npm pack's tarball strictly, checks its package.json against package.json from git, and
 * answers the tarball to publish: plain ustar, written from the entries it read, with "private" lifted.
 * @param {Buffer} tgz the tarball npm pack wrote
 * @param {string} packageJson package.json from git, read where no npm has run
 * @returns {Buffer}
 */
export function canonicalRelease(tgz, packageJson) {
    const entries = readStrictTar(gunzipSync(tgz));
    const manifest = entries.find((entry) => entry.name === MANIFEST && entry.type === '0');

    if (!manifest) {
        throw new ReleaseRefusal(`Pack the release with npm pack, as the tarball has no ${MANIFEST}.`);
    }

    const expected = expectedManifest(packageJson);
    let packed;

    try {
        packed = expectedManifest(manifest.data.toString('utf8'));
    } catch {
        throw new ReleaseRefusal(`Pack the release with npm pack, as the tarball's ${MANIFEST} is not JSON.`);
    }

    if (packed !== expected) {
        throw new ReleaseRefusal(`Find out what changed the packed package.json, as without "private" it is not package.json from git without "private".`);
    }

    manifest.data = Buffer.from(expected, 'utf8');

    const blocks = entries.flatMap((entry) => [header(entry), entry.data, padding(entry.data.length)]);

    return gzipSync(Buffer.concat([...blocks, Buffer.alloc(BLOCK * 2)]), { level: 9 });
}
