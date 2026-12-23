// Builds and reads npm-style tarballs (gzipped ustar, every path under package/) for the release
// scripts' tests, with its own reader, so the tests do not check the release scripts against themselves.
import { gunzipSync, gzipSync } from 'node:zlib';

const BLOCK = 512;

function header(name: string, size: number, type: string): Buffer {
    const block = Buffer.alloc(BLOCK);

    block.write(name, 0, 100, 'utf8');
    block.write('0000644\0', 100);
    block.write('0000000\0', 108);
    block.write('0000000\0', 116);
    block.write(`${size.toString(8).padStart(11, '0')}\0`, 124);
    block.write('00376750600\0', 136); // 1985-10-26, the time npm gives every entry
    block.write(type, 156);
    block.write('ustar\0', 257);
    block.write('00', 263);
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

export function entry(name: string, content: string | Buffer, type = '0'): Buffer {
    const data = typeof content === 'string' ? Buffer.from(content) : content;

    return Buffer.concat([header(name, data.length, type), data, padding(data.length)]);
}

// A pax extended header: records that apply to the entry after it.
export function pax(records: Record<string, string>): Buffer {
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

    return entry('PaxHeader/package.json', body, 'x');
}

export function tarball(...entries: Buffer[]): Buffer {
    return gzipSync(Buffer.concat([...entries, Buffer.alloc(BLOCK * 2)]));
}

export function manifestEntry(manifest: object): Buffer {
    return entry('package/package.json', `${JSON.stringify(manifest, null, 2)}\n`);
}

// Every entry's name and content, in order. Throws on a header whose checksum is wrong.
export function readEntries(tgz: Buffer): Array<{ name: string; content: Buffer }> {
    const tar = gunzipSync(tgz);
    const entries: Array<{ name: string; content: Buffer }> = [];

    for (let offset = 0; offset + BLOCK <= tar.length; ) {
        const block = tar.subarray(offset, offset + BLOCK);

        if (block.every((byte) => byte === 0)) {
            break;
        }

        const recorded = parseInt(block.subarray(148, 156).toString('latin1').replace(/\0.*$/s, '').trim(), 8);

        if (recorded !== checksum(block)) {
            throw new Error(`Bad checksum at offset ${offset}.`);
        }

        const name = block.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '');
        const size = parseInt(block.subarray(124, 136).toString('latin1').replace(/\0.*$/s, '').trim(), 8);

        entries.push({ name, content: tar.subarray(offset + BLOCK, offset + BLOCK + size) });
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
