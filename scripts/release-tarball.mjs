// @ts-check
// Reads the tarball that npm pack wrote strictly, and builds the one that is published from what
// it read. The repository's package.json keeps "private": true, so a plain npm publish refuses.
//
// The build that packed the tarball ran dependency code, so the tarball is checked before npm
// sees it:
// - Only files, folders and pax headers that set a path, a time in seconds, or the size the
//   header already has are allowed, each record's length in plain decimal digits, as tar reads it,
//   and no newline in any value, which tar would read as the end of a record: no links, no GNU long
//   names, no global pax headers, nothing after the end of the archive.
// - Every name is a plain path under package/, each one once, whatever its case: no ./, no //, no
//   .., so tar cannot read another package.json than the one checked here.
// - It holds only package.json, files under dist/, src/theme.css, src/docs.css, and a README or
//   LICENSE. npm publish derives manifest fields from other files: an install script from a *.gyp
//   file, a start script from server.js, contributors from AUTHORS. npm also packs the rest of src/
//   and .storybook/fake-adapter.ts, for an app that installs from git and reads the source. An app
//   that installs a release reads dist/, so the release leaves them out.
// - Every file outside dist/ is the one in git, byte for byte, and every file the release read
//   from git is in it. The packed package.json, without "private", must be package.json from git
//   without "private", as expectedManifest writes it. So its name, version and publishConfig are
//   the ones in git.
// canonicalRelease then writes a new archive, plain ustar, with a pax path only for a name that
// ustar cannot hold, from the entries it read, with that package.json, and that is what npm
// publishes. Only the content of dist/ rests on the build.
//
// It imports only Node's own modules, so it runs where no npm ci has run.

import { gunzipSync, gzipSync } from 'node:zlib';

const BLOCK = 512;
const MANIFEST = 'package/package.json';
const PAX_KEYS = new Set(['path', 'mtime', 'atime', 'ctime', 'size']);
const PAX_TIMES = new Set(['mtime', 'atime', 'ctime']);
// Seconds since 1970, whole or decimal, as tar writes a time.
const PAX_TIME = /^\d+(\.\d+)?$/;
// A pax record's length, as tar reads it: parseInt, then the key after the length's own digits. So
// no sign, no leading zero, no hex, no fraction.
const PAX_LENGTH = /^[1-9]\d*$/;
// npm packs README*, LICENSE* and LICENCE* at the root whatever "files" says; a name that ends in ~
// or $ is a backup, which npm leaves out.
const ROOT_DOCUMENT = /^(readme|license|licence)(\..*[^~$])?$/i;

/**
 * The files a release reads from git, from the root of a checkout: package.json, and each file
 * outside dist/ that npm packs. The publish job's sparse checkout holds exactly these.
 */
export const RELEASE_FILES = ['package.json', 'README.md', 'LICENSE.md', 'src/theme.css', 'src/docs.css'];

/**
 * What "files" names only for an app that installs the package from git: npm then runs no prepare
 * when the app sets ignore-scripts, so there is no dist/, and the app reads the source and the fake
 * adapter of its Storybook. A release leaves them out, but for src/theme.css and src/docs.css.
 */
export const GIT_INSTALL_FILES = ['src', '.storybook/fake-adapter.ts'];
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
 * Pax records: lines of "<length> <key>=<value>\n". Only a path, times and the size are allowed.
 * tar splits the records on newlines, and this reader by their lengths, so a value with a newline
 * could hide a record that only tar reads. A length that is not plain decimal digits, such as 0x1c,
 * 027 or +27, is one that tar reads another way: it drops the record, or reads another key.
 * @param {Buffer} data
 * @returns {Record<string, string>}
 */
function paxRecords(data) {
    /** @type {Record<string, string>} */
    const records = {};

    for (let offset = 0; offset < data.length; ) {
        const space = data.indexOf(0x20, offset);
        const digits = space === -1 ? '' : data.subarray(offset, space).toString('latin1');
        const length = PAX_LENGTH.test(digits) ? Number(digits) : 0;

        if (length <= 0 || offset + length > data.length || data[offset + length - 1] !== 0x0a) {
            throw new ReleaseRefusal('Pack the release with npm pack, as the tarball has a pax header that cannot be read.');
        }

        const record = data.subarray(space + 1, offset + length - 1).toString('utf8');
        const equals = record.indexOf('=');
        const key = record.slice(0, equals);

        if (equals <= 0 || !PAX_KEYS.has(key)) {
            throw new ReleaseRefusal(`Pack the release with npm pack, as the tarball has a pax header that sets ${JSON.stringify(key)}, not only a path or a time.`);
        }

        const value = record.slice(equals + 1);

        if (value.includes('\n')) {
            throw new ReleaseRefusal(`Pack the release with npm pack, as the tarball has a pax ${key} with a newline in it.`);
        }

        if (PAX_TIMES.has(key) && !PAX_TIME.test(value)) {
            throw new ReleaseRefusal(`Pack the release with npm pack, as the tarball has a pax ${key} that is not a time in seconds.`);
        }

        records[key] = value;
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

        if (pax?.size !== undefined && pax.size !== String(size)) {
            throw new ReleaseRefusal(`Pack the release with npm pack, as the tarball has a pax size of ${JSON.stringify(pax.size)} for an entry whose header says ${size}.`);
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
 * @param {Buffer} block
 * @param {number} start
 * @param {number} length
 * @param {number} value
 */
function writeNumber(block, start, length, value) {
    block.write(`${value.toString(8).padStart(length - 1, '0')}\0`, start, length, 'latin1');
}

/**
 * A ustar header block, with no owner and no link.
 * @param {{ name: string, prefix: string, mode: number, size: number, mtime: number, type: string }} fields
 */
function headerBlock({ name, prefix, mode, size, mtime, type }) {
    const block = Buffer.alloc(BLOCK);

    block.write(name, 0, 100, 'utf8');
    writeNumber(block, 100, 8, mode);
    writeNumber(block, 108, 8, 0);
    writeNumber(block, 116, 8, 0);
    writeNumber(block, 124, 12, size);
    writeNumber(block, 136, 12, mtime);
    block.write(type, 156, 1, 'latin1');
    USTAR.copy(block, 257);
    block.write(prefix, 345, 155, 'utf8');
    block.write(`${checksum(block).toString(8).padStart(6, '0')}\0 `, 148, 8, 'latin1');

    return block;
}

/**
 * One pax record, "<length> <key>=<value>\n", whose length counts its own digits.
 * @param {string} key
 * @param {string} value
 */
function paxRecord(key, value) {
    const rest = Buffer.byteLength(` ${key}=${value}\n`, 'utf8');
    let length = rest + 1;

    while (String(length).length + rest !== length) {
        length = String(length).length + rest;
    }

    return `${length} ${key}=${value}\n`;
}

/**
 * An entry's header: plain ustar, its name split into the ustar prefix where it must be. A name that
 * ustar cannot hold, such as one with a part over 100 bytes, gets a pax header with its path before
 * it, as node-tar writes one.
 * @param {TarEntry} entry
 */
function header(entry) {
    const name = entry.type === '5' ? `${entry.name}/` : entry.name;
    const fields = { mode: entry.mode, size: entry.data.length, mtime: entry.mtime, type: entry.type };
    const bytes = Buffer.byteLength(name, 'utf8');
    const split = name.lastIndexOf('/', name.length - 2);

    if (bytes <= 100) {
        return headerBlock({ ...fields, name, prefix: '' });
    }

    if (split > 0 && Buffer.byteLength(name.slice(0, split), 'utf8') <= 155 && Buffer.byteLength(name.slice(split + 1), 'utf8') <= 100) {
        return headerBlock({ ...fields, name: name.slice(split + 1), prefix: name.slice(0, split) });
    }

    const records = Buffer.from(paxRecord('path', name), 'utf8');
    const base = name.slice(split + 1);

    return Buffer.concat([
        headerBlock({ name: `PaxHeader/${base}`.slice(0, 99), prefix: '', mode: 0o644, size: records.length, mtime: entry.mtime, type: 'x' }),
        records,
        padding(records.length),
        headerBlock({ ...fields, name: base.slice(0, 100), prefix: '' }),
    ]);
}

/**
 * Whether npm packed the entry only for an install from git, so the release leaves it out: a file
 * under src/ but src/theme.css and src/docs.css, a folder under src/, and .storybook/fake-adapter.ts
 * and its folder.
 * @param {TarEntry} entry
 */
function forGitInstallOnly(entry) {
    const path = entry.name.slice('package/'.length);

    if (entry.type === '5') {
        return path.startsWith('src/') || path === '.storybook';
    }

    return path === '.storybook/fake-adapter.ts' || (path.startsWith('src/') && path !== 'src/theme.css' && path !== 'src/docs.css');
}

/**
 * The entry's path inside the package, refused unless the release may hold it: package.json, a file
 * or folder under dist/, src/theme.css, src/docs.css, or a README or LICENSE at the root.
 * @param {TarEntry} entry
 */
function releasePath(entry) {
    const path = entry.name.slice('package/'.length);
    const allowed =
        entry.type === '5'
            ? path === 'dist' || path.startsWith('dist/') || path === 'src'
            : path === 'package.json' ||
              path.startsWith('dist/') ||
              path === 'src/theme.css' ||
              path === 'src/docs.css' ||
              ROOT_DOCUMENT.test(path);

    if (!allowed) {
        throw new ReleaseRefusal(
            `Find out what added ${JSON.stringify(entry.name)} to the tarball, as a release holds only package.json, dist/, src/theme.css, src/docs.css, and a README or LICENSE from git.`,
        );
    }

    return path;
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
 * Reads npm pack's tarball strictly, leaves out what npm packs only for an install from git, checks
 * every other file outside dist/ against the one from git, and answers the tarball to publish: plain
 * ustar, written from the entries it kept, with "private" lifted from package.json.
 * @param {Buffer} tgz the tarball npm pack wrote
 * @param {Record<string, string | Buffer>} files the release's files from git, by their path in the
 *   package: package.json, and each other one of RELEASE_FILES that git has, read where no npm has run
 * @returns {Buffer}
 */
export function canonicalRelease(tgz, files) {
    const entries = readStrictTar(gunzipSync(tgz)).filter((entry) => !forGitInstallOnly(entry));
    const manifest = entries.find((entry) => entry.name === MANIFEST && entry.type === '0');

    if (typeof files['package.json'] === 'undefined') {
        throw new ReleaseRefusal('Read package.json from git, as the release checks the tarball against it.');
    }

    if (!manifest) {
        throw new ReleaseRefusal(`Pack the release with npm pack, as the tarball has no ${MANIFEST}.`);
    }

    const expected = expectedManifest(files['package.json'].toString());
    let packed;

    try {
        packed = expectedManifest(manifest.data.toString('utf8'));
    } catch {
        throw new ReleaseRefusal(`Pack the release with npm pack, as the tarball's ${MANIFEST} is not JSON.`);
    }

    if (packed !== expected) {
        throw new ReleaseRefusal(`Find out what changed the packed package.json, as without "private" it is not package.json from git without "private".`);
    }

    for (const entry of entries) {
        const path = releasePath(entry);
        const fromGit = files[path];

        if (entry.type === '5' || path.startsWith('dist/') || path === 'package.json') {
            continue;
        }

        if (fromGit === undefined) {
            throw new ReleaseRefusal(`Find out what added ${path} to the tarball, as the release did not read it from git, and every file outside dist/ must be the one in git.`);
        }

        if (!entry.data.equals(Buffer.from(fromGit))) {
            throw new ReleaseRefusal(`Find out what changed ${path} in the tarball, as it is not ${path} from git.`);
        }
    }

    for (const path of Object.keys(files)) {
        if (!entries.some((entry) => entry.type === '0' && entry.name === `package/${path}`)) {
            throw new ReleaseRefusal(`Pack the release with npm pack, as the tarball has no ${path}, which git has.`);
        }
    }

    manifest.data = Buffer.from(expected, 'utf8');

    const blocks = entries.flatMap((entry) => [header(entry), entry.data, padding(entry.data.length)]);

    return gzipSync(Buffer.concat([...blocks, Buffer.alloc(BLOCK * 2)]), { level: 9 });
}
