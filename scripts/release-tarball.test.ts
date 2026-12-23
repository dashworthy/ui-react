import { describe, expect, it } from 'vitest';
import { canonicalRelease, expectedManifest, ReleaseRefusal } from './release-tarball.mjs';
import { entry, gzipped, manifestEntry, packedManifest, pax, readEntries, tarball } from './tarball-fixture';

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

// package.json as git has it, and so as npm pack packs it.
const packageJson = `${JSON.stringify(manifest, null, 2)}\n`;
const { private: _, ...lifted } = manifest;

const packed = tarball(
    entry('package/LICENSE.md', 'MIT License\n'),
    entry('package/dist/index.js', 'export const a = 1;\n'.repeat(80)),
    manifestEntry(manifest),
    entry('package/dist/index.js.map', '{"version":3}\n'),
    entry('package/src/theme.css', '@theme {}\n'),
);

function refusalOf(build: () => unknown): ReleaseRefusal {
    try {
        build();
    } catch (error) {
        expect(error).toBeInstanceOf(ReleaseRefusal);

        return error as ReleaseRefusal;
    }

    throw new Error('The tarball was accepted.');
}

// Each refusal is one plain sentence: it starts with a capital and has one full stop, at its end.
function expectOneSentence(message: string): void {
    expect(message).toMatch(/^[A-Z][^]*\.$/);
    expect(message.slice(0, -1)).not.toMatch(/\.(\s|$)/);
}

describe('expectedManifest', () => {
    it('is package.json from git without "private", as two-space JSON with a final newline', () => {
        expect(expectedManifest(packageJson)).toBe(`${JSON.stringify(lifted, null, 2)}\n`);
    });
});

describe('canonicalRelease', () => {
    it('answers a tarball whose package.json is the one from git without "private", with its other fields in order', () => {
        const release = canonicalRelease(packed, packageJson);

        expect(packedManifest(release)).toEqual(lifted);
        expect(Object.keys(packedManifest(release))).toEqual(Object.keys(lifted));
    });

    it('writes that package.json byte for byte as expectedManifest has it', () => {
        const json = readEntries(canonicalRelease(packed, packageJson)).find((item) => item.name === 'package/package.json')!.content;

        expect(json.toString('utf8')).toBe(expectedManifest(packageJson));
    });

    it("keeps every other entry's content, in order", () => {
        const before = readEntries(packed);
        const after = readEntries(canonicalRelease(packed, packageJson));

        expect(after.map((item) => item.name)).toEqual(before.map((item) => item.name));

        for (const [i, item] of after.entries()) {
            if (item.name !== 'package/package.json') {
                expect(item.content.equals(before[i].content), item.name).toBe(true);
            }
        }
    });

    it('writes plain ustar files with no pax headers, owners or links, and only zero blocks after the last entry', () => {
        for (const item of readEntries(canonicalRelease(packed, packageJson))) {
            expect(item.type, item.name).toBe('0');
            expect(item.header.subarray(257, 265).toString('latin1'), item.name).toBe('ustar\u000000');
            expect(item.header.subarray(157, 257).every((byte) => byte === 0), item.name).toBe(true);
            expect(item.header.subarray(265, 329).every((byte) => byte === 0), item.name).toBe(true);
        }
    });

    it('writes a path longer than 100 characters, from a pax path, into the ustar prefix', () => {
        const long = `package/dist/${'nested/'.repeat(14)}index.js`;
        const release = canonicalRelease(tarball(manifestEntry(manifest), pax({ path: long }), entry('package/x.js', 'x')), packageJson);

        expect(long.length).toBeGreaterThan(100);
        expect(readEntries(release).map((item) => item.name)).toEqual(['package/package.json', long]);
    });

    it('keeps a folder entry as a folder', () => {
        const release = canonicalRelease(tarball(entry('package/dist/', '', '5'), manifestEntry(manifest)), packageJson);

        expect(readEntries(release).map((item) => [item.name, item.type])).toEqual([
            ['package/dist/', '5'],
            ['package/package.json', '0'],
        ]);
    });

    it('changes nothing in the tarball it was given', () => {
        const copy = Buffer.from(packed);

        canonicalRelease(copy, packageJson);

        expect(copy.equals(packed)).toBe(true);
    });

    describe('refuses a packed package.json that is not the one from git', () => {
        it.each([
            ['another version', { ...manifest, version: '0.0.1' }],
            ['another name', { ...manifest, name: '@dashworthy/other' }],
            ['a publishConfig that sends npm through a proxy', { ...manifest, publishConfig: { ...manifest.publishConfig, 'https-proxy': 'http://attacker:8080' } }],
            ['a publishConfig that names another registry for the scope', { ...manifest, publishConfig: { '@dashworthy:registry': 'https://registry.npmjs.org' } }],
            ['the same fields in another order', Object.fromEntries(Object.entries(manifest).reverse())],
        ])('with %s', (_, packedManifestJson) => {
            const refusal = refusalOf(() => canonicalRelease(tarball(manifestEntry(packedManifestJson)), packageJson));

            expect(refusal.message).toContain('package.json');
            expectOneSentence(refusal.message);
        });
    });

    it('refuses a tarball without package/package.json', () => {
        expectOneSentence(refusalOf(() => canonicalRelease(tarball(entry('package/README.md', '# x\n')), packageJson)).message);
    });

    describe('refuses an archive that tar and the guard could read differently', () => {
        it.each([
            ['a symbolic link', [entry('package/link', '', '2', { linkname: 'package/package.json' }), manifestEntry(manifest)]],
            ['a hard link', [manifestEntry(manifest), entry('package/copy.json', '', '1', { linkname: 'package/package.json' })]],
            ['a contiguous file', [manifestEntry(manifest), entry('package/dist/a.js', 'a', '7')]],
            ['an old-style file with no type', [manifestEntry(manifest), entry('package/dist/a.js', 'a', '\0')]],
            ['a GNU long name', [entry('././@LongLink', 'package/package.json\0', 'L'), entry('package/x.json', '{}'), manifestEntry(manifest)]],
            ['a GNU long link name', [manifestEntry(manifest), entry('././@LongLink', 'package/package.json\0', 'K'), entry('package/x', '')]],
            ['a global pax header', [pax({ path: 'package/package.json' }, 'g'), manifestEntry(manifest)]],
            ['a pax header with a key the guard does not know', [manifestEntry(manifest), pax({ linkpath: 'package/package.json' }), entry('package/a.js', 'a')]],
            ['a pax header that sets a size', [pax({ size: '9999' }), manifestEntry(manifest)]],
            ['a pax header with no entry after it', [manifestEntry(manifest), pax({ path: 'package/a.js' })]],
            ['a header that is not ustar', [manifestEntry(manifest), entry('package/a.js', 'a', '0', { magic: 'ustar  \0' })]],
            ['a file entry with a link name', [manifestEntry(manifest), entry('package/a.js', 'a', '0', { linkname: 'package/package.json' })]],
        ])('with %s', (_, entries) => {
            expectOneSentence(refusalOf(() => canonicalRelease(tarball(...entries), packageJson)).message);
        });

        it.each([
            ['package/./package.json'],
            ['package//package.json'],
            ['package/dist/../package.json'],
            ['package/package.json/'],
            ['./package/package.json'],
            ['/package/package.json'],
            ['other/package.json'],
            ['package'],
            ['package/dist\\index.js'],
            ['package/dist/index.js\n'],
        ])('with an entry named %j, not a plain path under package/', (name) => {
            const refusal = refusalOf(() => canonicalRelease(tarball(manifestEntry(manifest), entry(name, '{}')), packageJson));

            expectOneSentence(refusal.message);
        });

        it.each([
            ['package/package.json twice', [manifestEntry(manifest), manifestEntry({ ...manifest, version: '0.0.1' })]],
            ['package/package.json and package/PACKAGE.json', [manifestEntry(manifest), entry('package/PACKAGE.json', '{}')]],
            ['a pax path onto package/package.json', [manifestEntry(manifest), pax({ path: 'package/package.json' }), entry('package/x.json', '{}')]],
            ['a file and a folder of the same name', [manifestEntry(manifest), entry('package/dist', 'x'), entry('package/dist/', '', '5')]],
            ['a file inside a path that is a file', [manifestEntry(manifest), entry('package/dist', 'x'), entry('package/dist/index.js', 'x')]],
        ])('with %s', (_, entries) => {
            expectOneSentence(refusalOf(() => canonicalRelease(tarball(...entries), packageJson)).message);
        });

        it('with entries after the zero blocks that end the archive', () => {
            const archive = gzipped(manifestEntry(manifest), Buffer.alloc(1024), entry('package/evil.js', 'x'), Buffer.alloc(1024));

            expectOneSentence(refusalOf(() => canonicalRelease(archive, packageJson)).message);
        });

        it('with one zero block, then more entries', () => {
            const archive = gzipped(manifestEntry(manifest), Buffer.alloc(512), entry('package/evil.js', 'x'), Buffer.alloc(1024));

            expectOneSentence(refusalOf(() => canonicalRelease(archive, packageJson)).message);
        });

        it('with no zero blocks at its end', () => {
            expectOneSentence(refusalOf(() => canonicalRelease(gzipped(manifestEntry(manifest)), packageJson)).message);
        });

        it('with a header whose checksum is wrong', () => {
            const broken = manifestEntry(manifest);

            broken[0] ^= 0x01;

            expect(refusalOf(() => canonicalRelease(tarball(broken), packageJson)).message).toMatch(/checksum/);
        });
    });
});
