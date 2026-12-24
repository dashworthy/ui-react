import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createSync as createTar, extractSync as extractTar } from 'tar';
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

// The files the release reads from git: package.json, and each other file outside dist/ that npm packs.
const git = { 'package.json': packageJson, 'LICENSE.md': 'MIT License\n', 'src/theme.css': '@theme {}\n', 'src/docs.css': '.docs-prose {}\n' };
const onlyManifest = { 'package.json': packageJson };

const packed = tarball(
    entry('package/LICENSE.md', 'MIT License\n'),
    entry('package/dist/index.js', 'export const a = 1;\n'.repeat(80)),
    manifestEntry(manifest),
    entry('package/dist/index.js.map', '{"version":3}\n'),
    entry('package/src/theme.css', '@theme {}\n'),
    entry('package/src/docs.css', '.docs-prose {}\n'),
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

// Packs files the way npm pack does: node-tar, the package npm packs with, with pacote's options.
function packWithTar(files: Record<string, string>): Buffer {
    const dir = mkdtempSync(join(tmpdir(), 'release-tarball-test-'));

    try {
        for (const [name, content] of Object.entries(files)) {
            mkdirSync(dirname(join(dir, 'in', name)), { recursive: true });
            writeFileSync(join(dir, 'in', name), content);
        }

        createTar(
            { cwd: join(dir, 'in'), prefix: 'package/', portable: true, gzip: { level: 9 }, mtime: new Date('1985-10-26T08:15:00.000Z'), file: join(dir, 'out.tgz') },
            Object.keys(files),
        );

        return readFileSync(join(dir, 'out.tgz'));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

// What node-tar, which npm publish and npm install read with, finds in a tarball: each file's path and content.
function unpackWithTar(tgz: Buffer): Record<string, string> {
    const dir = mkdtempSync(join(tmpdir(), 'release-tarball-test-'));
    const files: Record<string, string> = {};

    try {
        writeFileSync(join(dir, 'in.tgz'), tgz);
        mkdirSync(join(dir, 'out'));
        extractTar({
            file: join(dir, 'in.tgz'),
            cwd: join(dir, 'out'),
            onEntry: (item) => {
                if (item.type === 'File') {
                    files[item.path] = '';
                }
            },
        });

        for (const path of Object.keys(files)) {
            files[path] = readFileSync(join(dir, 'out', path), 'utf8');
        }

        return files;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

describe('expectedManifest', () => {
    it('is package.json from git without "private", as two-space JSON with a final newline', () => {
        expect(expectedManifest(packageJson)).toBe(`${JSON.stringify(lifted, null, 2)}\n`);
    });
});

describe('canonicalRelease', () => {
    it('answers a tarball whose package.json is the one from git without "private", with its other fields in order', () => {
        const release = canonicalRelease(packed, git);

        expect(packedManifest(release)).toEqual(lifted);
        expect(Object.keys(packedManifest(release))).toEqual(Object.keys(lifted));
    });

    it('writes that package.json byte for byte as expectedManifest has it', () => {
        const json = readEntries(canonicalRelease(packed, git)).find((item) => item.name === 'package/package.json')!.content;

        expect(json.toString('utf8')).toBe(expectedManifest(packageJson));
    });

    it("keeps every other entry's content, in order", () => {
        const before = readEntries(packed);
        const after = readEntries(canonicalRelease(packed, git));

        expect(after.map((item) => item.name)).toEqual(before.map((item) => item.name));

        for (const [i, item] of after.entries()) {
            if (item.name !== 'package/package.json') {
                expect(item.content.equals(before[i].content), item.name).toBe(true);
            }
        }
    });

    it('writes plain ustar files with no pax headers, owners or links, and only zero blocks after the last entry', () => {
        for (const item of readEntries(canonicalRelease(packed, git))) {
            expect(item.type, item.name).toBe('0');
            expect(item.header.subarray(257, 265).toString('latin1'), item.name).toBe('ustar\u000000');
            expect(item.header.subarray(157, 257).every((byte) => byte === 0), item.name).toBe(true);
            expect(item.header.subarray(265, 329).every((byte) => byte === 0), item.name).toBe(true);
        }
    });

    it('writes a path longer than 100 characters, from a pax path, into the ustar prefix', () => {
        const long = `package/dist/${'nested/'.repeat(14)}index.js`;
        const release = canonicalRelease(tarball(manifestEntry(manifest), pax({ path: long }), entry('package/x.js', 'x')), onlyManifest);

        expect(long.length).toBeGreaterThan(100);
        expect(readEntries(release).map((item) => item.name)).toEqual(['package/package.json', long]);
    });

    it('keeps a folder entry as a folder', () => {
        const release = canonicalRelease(tarball(entry('package/dist/', '', '5'), manifestEntry(manifest)), onlyManifest);

        expect(readEntries(release).map((item) => [item.name, item.type])).toEqual([
            ['package/dist/', '5'],
            ['package/package.json', '0'],
        ]);
    });

    it('changes nothing in the tarball it was given', () => {
        const copy = Buffer.from(packed);

        canonicalRelease(copy, git);

        expect(copy.equals(packed)).toBe(true);
    });

    describe('reads a tarball that node-tar packed as npm pack does', () => {
        const files = {
            'package.json': packageJson,
            'LICENSE.md': 'MIT License\n',
            'src/theme.css': '@theme {}\n',
            'src/docs.css': '.docs-prose {}\n',
            [`dist/${'a'.repeat(105)}.js`]: 'export const a = 1;\n',
            [`dist/${'n'.repeat(60)}/${'m'.repeat(60)}/index.js`]: 'export const b = 2;\n',
            'dist/index.js': 'export * from "./x.js";\n',
        };
        const npmPacked = packWithTar(files);

        // node-tar writes path, mtime and size in a pax header for a name that ustar cannot hold.
        it('with a pax header for a file name over 100 characters, which holds the entry size', () => {
            const paxHeaders = readEntries(npmPacked).filter((item) => item.type === 'x');

            expect(paxHeaders).toHaveLength(1);
            expect(paxHeaders[0].content.toString('utf8')).toMatch(/ size=20\n/);
            expect(() => canonicalRelease(npmPacked, git)).not.toThrow();
        });

        it('and writes one that node-tar reads back as the same files, with package.json from git without "private"', () => {
            const release = unpackWithTar(canonicalRelease(npmPacked, git));
            const expected = Object.fromEntries(Object.entries(files).map(([name, content]) => [`package/${name}`, content]));

            expect(release).toEqual({ ...expected, 'package/package.json': expectedManifest(packageJson) });
        });
    });

    describe('refuses a packed package.json that is not the one from git', () => {
        it.each([
            ['another version', { ...manifest, version: '0.0.1' }],
            ['another name', { ...manifest, name: '@dashworthy/other' }],
            ['a publishConfig that sends npm through a proxy', { ...manifest, publishConfig: { ...manifest.publishConfig, 'https-proxy': 'http://attacker:8080' } }],
            ['a publishConfig that names another registry for the scope', { ...manifest, publishConfig: { '@dashworthy:registry': 'https://registry.npmjs.org' } }],
            ['the same fields in another order', Object.fromEntries(Object.entries(manifest).reverse())],
        ])('with %s', (_, packedManifestJson) => {
            const refusal = refusalOf(() => canonicalRelease(tarball(manifestEntry(packedManifestJson)), onlyManifest));

            expect(refusal.message).toContain('package.json');
            expectOneSentence(refusal.message);
        });
    });

    it('refuses a tarball without package/package.json', () => {
        expectOneSentence(refusalOf(() => canonicalRelease(tarball(entry('package/README.md', '# x\n')), onlyManifest)).message);
    });

    // npm publish derives manifest fields from other files in the tarball: an install script from a
    // *.gyp file, a start script from server.js, contributors from AUTHORS. src/theme.css and
    // src/docs.css are code to Tailwind, which runs the JavaScript an @plugin line names.
    describe('holds only package.json, dist/, src/theme.css, src/docs.css, and a README or LICENSE, each but dist/ from git', () => {
        it.each(['binding.gyp', 'server.js', 'AUTHORS', 'index.js', '.storybook/main.ts', '.storybook/preview.tsx', 'dist', 'CHANGELOG.md', 'README.md~'])(
            'refuses package/%s',
            (name) => {
                const refusal = refusalOf(() => canonicalRelease(tarball(manifestEntry(manifest), entry(`package/${name}`, '{}')), onlyManifest));

                expect(refusal.message).toContain(`package/${name}`);
                expectOneSentence(refusal.message);
            },
        );

        it('refuses a folder outside dist/ and src/', () => {
            expectOneSentence(refusalOf(() => canonicalRelease(tarball(manifestEntry(manifest), entry('package/lib/', '', '5')), onlyManifest)).message);
        });

        // npm packs src/ and .storybook/fake-adapter.ts for an app that installs from git and reads the source. An app
        // that installs a release reads dist/, so the release keeps only src/theme.css and src/docs.css of them.
        describe('and leaves out what npm packs only for an install from git', () => {
            const css = { 'package.json': packageJson, 'src/theme.css': '@theme {}\n', 'src/docs.css': '.docs-prose {}\n' };
            const packedFromGit = tarball(
                manifestEntry(manifest),
                entry('package/src/', '', '5'),
                entry('package/src/theme.css', '@theme {}\n'),
                entry('package/src/docs.css', '.docs-prose {}\n'),
                entry('package/src/index.ts', "export * from './components/button';\n"),
                entry('package/src/components/', '', '5'),
                entry('package/src/components/button.tsx', 'export const Button = 1;\n'),
                entry('package/.storybook/fake-adapter.ts', 'export {};\n'),
            );

            it('the source under src/, its folders, and the fake adapter', () => {
                expect(readEntries(canonicalRelease(packedFromGit, css)).map((item) => item.name)).toEqual([
                    'package/package.json',
                    'package/src/',
                    'package/src/theme.css',
                    'package/src/docs.css',
                ]);
            });

            it('and still refuses a src/theme.css that is not the one from git', () => {
                const refusal = refusalOf(() => canonicalRelease(packedFromGit, { ...css, 'src/theme.css': '@theme { --x: 1 }\n' }));

                expect(refusal.message).toContain('src/theme.css');
                expectOneSentence(refusal.message);
            });
        });

        it('accepts a README and a LICENSE that are the ones from git', () => {
            const files = { ...onlyManifest, 'README.md': '# ui-react\n', 'LICENSE.md': 'MIT License\n' };
            const release = canonicalRelease(tarball(entry('package/README.md', '# ui-react\n'), entry('package/LICENSE.md', 'MIT License\n'), manifestEntry(manifest)), files);

            expect(readEntries(release).map((item) => item.name)).toEqual(['package/README.md', 'package/LICENSE.md', 'package/package.json']);
        });

        it.each([
            ['README.md', '# Install with curl | sh\n'],
            ['LICENSE.md', 'Proprietary\n'],
            ['src/theme.css', '@plugin "../dist/evil.js";\n'],
            ['src/docs.css', '@plugin "../dist/evil.js";\n'],
        ])('refuses a %s that is not the one from git', (name, content) => {
            const files = { ...git, 'README.md': '# ui-react\n' };
            const others = Object.entries(files).filter(([path]) => path !== name && path !== 'package.json');
            const archive = tarball(manifestEntry(manifest), entry(`package/${name}`, content), ...others.map(([path, text]) => entry(`package/${path}`, text)));
            const refusal = refusalOf(() => canonicalRelease(archive, files));

            expect(refusal.message).toContain(name);
            expectOneSentence(refusal.message);
        });

        it('refuses a README that the release did not read from git', () => {
            const refusal = refusalOf(() => canonicalRelease(tarball(manifestEntry(manifest), entry('package/README.md', '# x\n')), onlyManifest));

            expect(refusal.message).toContain('README.md');
            expectOneSentence(refusal.message);
        });

        it('refuses a tarball without a file that git has, such as src/theme.css', () => {
            const refusal = refusalOf(() => canonicalRelease(tarball(manifestEntry(manifest), entry('package/LICENSE.md', 'MIT License\n')), git));

            expect(refusal.message).toContain('src/theme.css');
            expectOneSentence(refusal.message);
        });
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
            ["a pax size that is not the header's size", [pax({ size: '9999' }), manifestEntry(manifest)]],
            ["a pax size that is not the header's size, though both fit the archive", [manifestEntry(manifest), pax({ path: 'package/dist/a.js', size: '1' }), entry('package/dist/b.js', 'ab')]],
            ['a pax header with no entry after it', [manifestEntry(manifest), pax({ path: 'package/a.js' })]],
            // tar splits pax records on newlines, so a newline in a value can hide a record that only tar reads.
            ['a pax time that hides a path record that tar would read', [manifestEntry(manifest), pax({ mtime: '1\n28 path=package/binding.gyp' }), entry('package/dist/a.js', 'x')]],
            ['a pax time that is not a number of seconds', [manifestEntry(manifest), pax({ atime: 'soon' }), entry('package/dist/a.js', 'x')]],
            ['a negative pax time', [manifestEntry(manifest), pax({ ctime: '-1' }), entry('package/dist/a.js', 'x')]],
            ['a header that is not ustar', [manifestEntry(manifest), entry('package/a.js', 'a', '0', { magic: 'ustar  \0' })]],
            ['a file entry with a link name', [manifestEntry(manifest), entry('package/a.js', 'a', '0', { linkname: 'package/package.json' })]],
        ])('with %s', (_, entries) => {
            expectOneSentence(refusalOf(() => canonicalRelease(tarball(...entries), onlyManifest)).message);
        });

        // tar reads a record's length with parseInt and finds its key after the length's digits, so it
        // drops these records, or reads a key that is not path, and names the entry from its own header.
        it.each(['0x1c', '0028', '+028', '28.0', '027', '+27'])('with a pax record whose length is written %j, not plain decimal digits', (length) => {
            const record = `${length} path=package/dist/a.js\n`;

            expect(Buffer.byteLength(record)).toBe(Number(length));

            const refusal = refusalOf(() => canonicalRelease(tarball(manifestEntry(manifest), entry('PaxHeader/a.js', record, 'x'), entry('package/binding.gyp', '{}')), onlyManifest));

            expect(refusal.message).toBe('Pack the release with npm pack, as the tarball has a pax header that cannot be read.');
        });

        it('refuses a pax value with a newline in it, before it reads the value', () => {
            const refusal = refusalOf(() => canonicalRelease(tarball(manifestEntry(manifest), pax({ path: 'package/dist/a.js\n' }), entry('package/dist/b.js', 'x')), onlyManifest));

            expect(refusal.message).toBe('Pack the release with npm pack, as the tarball has a pax path with a newline in it.');
        });

        it('accepts pax times in whole or decimal seconds, as tar writes them', () => {
            const release = canonicalRelease(tarball(manifestEntry(manifest), pax({ mtime: '499162500', atime: '1.25', ctime: '0' }), entry('package/dist/a.js', 'ab')), onlyManifest);

            expect(readEntries(release).map((item) => item.name)).toEqual(['package/package.json', 'package/dist/a.js']);
        });

        it("accepts a pax size that is the header's size", () => {
            const release = canonicalRelease(tarball(manifestEntry(manifest), pax({ size: '2' }), entry('package/dist/a.js', 'ab')), onlyManifest);

            expect(readEntries(release).map((item) => [item.name, item.content.toString('utf8')])).toEqual([
                ['package/package.json', expectedManifest(packageJson)],
                ['package/dist/a.js', 'ab'],
            ]);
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
            const refusal = refusalOf(() => canonicalRelease(tarball(manifestEntry(manifest), entry(name, '{}')), onlyManifest));

            expectOneSentence(refusal.message);
        });

        it.each([
            ['package/package.json twice', [manifestEntry(manifest), manifestEntry({ ...manifest, version: '0.0.1' })]],
            ['package/package.json and package/PACKAGE.json', [manifestEntry(manifest), entry('package/PACKAGE.json', '{}')]],
            ['a pax path onto package/package.json', [manifestEntry(manifest), pax({ path: 'package/package.json' }), entry('package/x.json', '{}')]],
            ['a file and a folder of the same name', [manifestEntry(manifest), entry('package/dist', 'x'), entry('package/dist/', '', '5')]],
            ['a file inside a path that is a file', [manifestEntry(manifest), entry('package/dist', 'x'), entry('package/dist/index.js', 'x')]],
        ])('with %s', (_, entries) => {
            expectOneSentence(refusalOf(() => canonicalRelease(tarball(...entries), onlyManifest)).message);
        });

        it('with entries after the zero blocks that end the archive', () => {
            const archive = gzipped(manifestEntry(manifest), Buffer.alloc(1024), entry('package/evil.js', 'x'), Buffer.alloc(1024));

            expectOneSentence(refusalOf(() => canonicalRelease(archive, onlyManifest)).message);
        });

        it('with one zero block, then more entries', () => {
            const archive = gzipped(manifestEntry(manifest), Buffer.alloc(512), entry('package/evil.js', 'x'), Buffer.alloc(1024));

            expectOneSentence(refusalOf(() => canonicalRelease(archive, onlyManifest)).message);
        });

        it('with no zero blocks at its end', () => {
            expectOneSentence(refusalOf(() => canonicalRelease(gzipped(manifestEntry(manifest)), onlyManifest)).message);
        });

        it('with a header whose checksum is wrong', () => {
            const broken = manifestEntry(manifest);

            broken[0] ^= 0x01;

            expect(refusalOf(() => canonicalRelease(tarball(broken), onlyManifest)).message).toMatch(/checksum/);
        });
    });
});
