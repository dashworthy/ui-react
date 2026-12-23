// Builds and reads npm-style tarballs (gzipped ustar, every path under package/) for the release
// scripts' tests, with its own reader, so the tests do not check the release scripts against themselves.
import { gunzipSync, gzipSync } from 'node:zlib';

const BLOCK = 512;

interface HeaderOptions {
    magic?: string;
    linkname?: string;
    mode?: number;
}

function header(name: string, size: number, type: string, { magic = 'ustar\u000000', linkname = '', mode = 0o644 }: HeaderOptions): Buffer {
    const block = Buffer.alloc(BLOCK);

    block.write(name, 0, 100, 'utf8');
    block.write(`${mode.toString(8).padStart(7, '0')}\0`, 100);
    block.write('0000000\0', 108);
    block.write('0000000\0', 116);
    block.write(`${size.toString(8).padStart(11, '0')}\0`, 124);
    block.write('00376750600\0', 136); // 1985-10-26, the time npm gives every entry
    block.write(type, 156);
    block.write(linkname, 157, 100, 'utf8');
    block.write(magic, 257, 8, 'latin1');
    block.fill(0x20, 148, 156);
    block.write(`${checksum(block).toString(8).padStart(6, '0')}\0 `, 148);

    return block;
}

function checksum(block: Buffer): number {
    let sum = 0;

    for (let i = 0; i < BLOCK; i++) {
        sum += i >= 148 && i < 156 ? 0x20 : block[i];
    }

    return sum;
}

function padding(length: number): Buffer {
    return Buffer.alloc((BLOCK - (length % BLOCK)) % BLOCK);
}

export function entry(name: string, content: string | Buffer, type = '0', options: HeaderOptions = {}): Buffer {
    const data = typeof content === 'string' ? Buffer.from(content) : content;

    return Buffer.concat([header(name, data.length, type, options), data, padding(data.length)]);
}

// A pax header: records that apply to the entry after it (type x) or to every entry after it (type g).
export function pax(records: Record<string, string>, type = 'x'): Buffer {
    const body = Object.entries(records)
        .map(([key, value]) => {
            const line = ` ${key}=${value}\n`;
            let length = line.length;

            while (`${length}${line}`.length !== length) {
                length = `${length}${line}`.length;
            }

            return `${length}${line}`;
        })
        .join('');

    return entry('PaxHeader/package.json', body, type);
}

// Entries, then the two zero blocks that end an archive, gzipped.
export function tarball(...entries: Buffer[]): Buffer {
    return gzipSync(Buffer.concat([...entries, Buffer.alloc(BLOCK * 2)]));
}

// Exactly these bytes, gzipped: for archives that end in the wrong place.
export function gzipped(...parts: Buffer[]): Buffer {
    return gzipSync(Buffer.concat(parts));
}

export function manifestEntry(manifest: object): Buffer {
    return entry('package/package.json', `${JSON.stringify(manifest, null, 2)}\n`);
}

export interface FixtureEntry {
    name: string;
    type: string;
    content: Buffer;
    header: Buffer;
}

function field(block: Buffer, start: number, length: number): string {
    return block.subarray(start, start + length).toString('utf8').replace(/\0.*$/s, '');
}

// Every entry's name (with its ustar prefix), type and content, in order. Throws on a header whose
// checksum is wrong, and on bytes after the end of the archive that are not zero.
export function readEntries(tgz: Buffer): FixtureEntry[] {
    const tar = gunzipSync(tgz);
    const entries: FixtureEntry[] = [];

    for (let offset = 0; offset + BLOCK <= tar.length; ) {
        const block = tar.subarray(offset, offset + BLOCK);

        if (block.every((byte) => byte === 0)) {
            if (!tar.subarray(offset).every((byte) => byte === 0)) {
                throw new Error(`Data after the end of the archive at offset ${offset}.`);
            }

            break;
        }

        const recorded = parseInt(field(block, 148, 8).trim(), 8);

        if (recorded !== checksum(block)) {
            throw new Error(`Bad checksum at offset ${offset}.`);
        }

        const prefix = field(block, 345, 155);
        const name = field(block, 0, 100);
        const size = parseInt(field(block, 124, 12).trim(), 8);

        entries.push({
            name: prefix ? `${prefix}/${name}` : name,
            type: String.fromCharCode(block[156]),
            content: tar.subarray(offset + BLOCK, offset + BLOCK + size),
            header: Buffer.from(block),
        });
        offset += BLOCK + size + padding(size).length;
    }

    return entries;
}

export function packedManifest(tgz: Buffer): Record<string, unknown> {
    const manifest = readEntries(tgz).find((item) => item.name === 'package/package.json');

    if (!manifest) {
        throw new Error('No package/package.json in the tarball.');
    }

    return JSON.parse(manifest.content.toString('utf8')) as Record<string, unknown>;
}
