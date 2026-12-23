import { describe, expect, it } from 'vitest';
import { liftPrivate, readPackedManifest } from './release-tarball.mjs';
import { entry, manifestEntry, packedManifest, pax, readEntries, tarball } from './tarball-fixture';

const manifest = {
    name: '@dashworthy/ui-react',
    version: '0.2.0',
    description: 'Shared React components. '.repeat(30), // over one 512-byte block, so sizes and padding change
    license: 'MIT',
    private: true,
    type: 'module',
    scripts: { prepare: 'npm run build', prepublishOnly: 'node scripts/release-guard.mjs prepublish' },
    publishConfig: { registry: 'https://npm.pkg.github.com' },
};

const packed = tarball(
    entry('package/LICENSE.md', 'MIT License\n'),
    entry('package/dist/index.js', 'export const a = 1;\n'.repeat(80)),
    manifestEntry(manifest),
    entry('package/dist/index.js.map', '{"version":3}\n'),
    entry('package/src/theme.css', '@theme {}\n'),
);

describe('liftPrivate', () => {
    it('removes "private" from the packed package.json and keeps its other fields, in order', () => {
        const lifted = packedManifest(liftPrivate(packed));
        const { private: _, ...rest } = manifest;

        expect(lifted).not.toHaveProperty('private');
        expect(lifted).toEqual(rest);
        expect(Object.keys(lifted)).toEqual(Object.keys(rest));
    });

    it('writes the package.json as npm does, two spaces and a final newline', () => {
        const json = readEntries(liftPrivate(packed)).find((item) => item.name === 'package/package.json')!.content;
        const { private: _, ...rest } = manifest;

        expect(json.toString('utf8')).toBe(`${JSON.stringify(rest, null, 2)}\n`);
    });

    it('keeps every other entry byte for byte, in order, with headers whose checksums tar accepts', () => {
        const before = readEntries(packed);
        const after = readEntries(liftPrivate(packed));

        expect(after.map((item) => item.name)).toEqual(before.map((item) => item.name));

        for (const [i, item] of after.entries()) {
            if (item.name !== 'package/package.json') {
                expect(item.content.equals(before[i].content), item.name).toBe(true);
            }
        }
    });

    it('changes nothing in the tarball it was given', () => {
        const copy = Buffer.from(packed);

        liftPrivate(copy);

        expect(copy.equals(packed)).toBe(true);
    });

    it('refuses a tarball without package/package.json', () => {
        expect(() => liftPrivate(tarball(entry('package/README.md', '# x\n')))).toThrow(/package\/package\.json/);
    });

    it('refuses a pax header that sets the size of package.json, which it would have to rewrite', () => {
        const withPax = tarball(pax({ size: '9999' }), manifestEntry(manifest));

        expect(() => liftPrivate(withPax)).toThrow(/pax/);
    });

    it('refuses an archive whose header checksum is wrong', () => {
        const tar = Buffer.concat([manifestEntry(manifest), Buffer.alloc(1024)]);

        tar[0] ^= 0xff;

        expect(() => liftPrivate(tarball(tar.subarray(0, tar.length - 1024)))).toThrow(/checksum/);
    });
});

describe('readPackedManifest', () => {
    it('reads package/package.json from the tarball', () => {
        expect(readPackedManifest(packed)).toEqual(manifest);
    });
});
