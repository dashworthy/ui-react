import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { OnLoadArgs, OnLoadResult, OnResolveArgs, OnResolveResult, PluginBuild } from 'esbuild';
import { afterEach, describe, expect, it } from 'vitest';

import { afterBuild, bundledPackages, dropRawSourceMaps, NOT_DECLARED, raw, thirdPartyNotices } from './build-output.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const made: string[] = [];

afterEach(() => {
    for (const dir of made.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** A new empty folder, removed after the test. */
function folder(): string {
    const dir = mkdtempSync(join(tmpdir(), 'build-output-'));

    made.push(dir);

    return dir;
}

/** Where Node finds `name` from the package in `from`: in its node_modules, or its parents'. */
function locate(from: string, name: string): string | null {
    for (let dir = from; ; dir = dirname(dir)) {
        const candidate = join(dir, 'node_modules', name);

        if (existsSync(join(candidate, 'package.json'))) {
            return candidate;
        }

        if (dir === ROOT) {
            return null;
        }
    }
}

/**
 * Mermaid and each package it needs to run, found in node_modules as Node
 * finds them, not from the lock the notices are written from: by folder,
 * each package's name and version.
 */
function mermaidTree(): Map<string, { name: string; version: string }> {
    const found = new Map<string, { name: string; version: string }>();
    const visit = (dir: string) => {
        if (found.has(dir)) {
            return;
        }

        const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
            name: string;
            version: string;
            dependencies?: Record<string, string>;
            optionalDependencies?: Record<string, string>;
        };

        found.set(dir, { name: manifest.name, version: manifest.version });

        for (const name of Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies })) {
            const at = locate(dir, name);

            if (at !== null) {
                visit(at);
            } else if (manifest.optionalDependencies?.[name] === undefined) {
                throw new Error(`${name}, which ${manifest.name} needs, is not installed`);
            }
        }
    };

    visit(join(ROOT, 'node_modules', 'mermaid'));

    return found;
}

/** The licence files a package ships. */
const licenceFiles = (dir: string) =>
    readdirSync(dir)
        .filter((name) => /^(licen[cs]e|copying)([.-]|$)/i.test(name))
        .map((name) => join(dir, name));

describe('the raw plugin', () => {
    it('names a ?raw module by its path in the package, so no builder’s own path goes into dist, and reads it as text', async () => {
        const resolvers: ((args: OnResolveArgs) => OnResolveResult | Promise<OnResolveResult>)[] = [];
        const loaders: ((args: OnLoadArgs) => OnLoadResult | Promise<OnLoadResult>)[] = [];

        await raw.setup({
            initialOptions: {},
            onResolve: (_options: unknown, resolver: (typeof resolvers)[number]) => resolvers.push(resolver),
            onLoad: (_options: unknown, loader: (typeof loaders)[number]) => loaders.push(loader),
        } as unknown as PluginBuild);

        const from = join(ROOT, 'src', 'lib', 'markdown');
        const bare = await resolvers[0]({ path: 'mermaid/dist/mermaid.min.js?raw', resolveDir: from } as OnResolveArgs);
        const relative = await resolvers[0]({ path: './mermaid-frame-runtime.js?raw', resolveDir: from } as OnResolveArgs);

        expect([bare.path, relative.path]).toEqual(['node_modules/mermaid/dist/mermaid.min.js', 'src/lib/markdown/mermaid-frame-runtime.js']);
        expect(await loaders[0]({ path: relative.path!, namespace: 'raw', pluginData: relative.pluginData } as OnLoadArgs)).toEqual({
            contents: readFileSync(join(from, 'mermaid-frame-runtime.js'), 'utf8'),
            loader: 'text',
        });
    });
});

describe('the source maps of the ?raw chunks', () => {
    it('are left out of dist, with the comment that points at them, and every other map is kept', () => {
        const dir = folder();
        const text = '// raw:node_modules/mermaid/dist/mermaid.min.js\nvar mermaid_min_default = "...";\nexport { mermaid_min_default as default };\n';

        // tsup 9, tree-shaking, writes the comment twice.
        writeFileSync(join(dir, 'mermaid.min-ABC.js'), `${text}//# sourceMappingURL=mermaid.min-ABC.js.map\n//# sourceMappingURL=mermaid.min-ABC.js.map\n`);
        writeFileSync(join(dir, 'mermaid.min-ABC.js.map'), JSON.stringify({ version: 3, sources: ['raw:node_modules/mermaid/dist/mermaid.min.js'], mappings: '' }));
        writeFileSync(join(dir, 'markdown.js'), 'export {};\n//# sourceMappingURL=markdown.js.map');
        writeFileSync(join(dir, 'markdown.js.map'), JSON.stringify({ version: 3, sources: ['../src/markdown.ts'], mappings: '' }));

        dropRawSourceMaps(dir);

        expect(readdirSync(dir).sort()).toEqual(['markdown.js', 'markdown.js.map', 'mermaid.min-ABC.js']);
        expect(readFileSync(join(dir, 'mermaid.min-ABC.js'), 'utf8')).toBe(text);
        expect(readFileSync(join(dir, 'markdown.js'), 'utf8')).toContain('sourceMappingURL=markdown.js.map');
    });
});

describe('the third-party notices', () => {
    const notices = thirdPartyNotices(ROOT);

    it('list mermaid and each package it needs to run, as installed, with its version and licence', () => {
        const listed = bundledPackages(ROOT);
        const tree = [...mermaidTree().values()].filter(({ name }) => !name.startsWith('@types/'));

        expect(tree.length).toBeGreaterThan(50);
        expect(listed.map(({ name, version }) => `${name}@${version}`).sort()).toEqual(tree.map(({ name, version }) => `${name}@${version}`).sort());

        for (const { name, version, licence } of listed) {
            expect(notices).toContain(`| \`${name}\` | ${version} | ${licence} |`);
        }

        expect(listed.map(({ name }) => name)).toEqual(expect.arrayContaining(['mermaid', 'elkjs', 'dompurify', 'chevrotain', 'd3-sankey', 'robust-predicates', 'lodash-es']));
    });

    it('hold the licence text each of those packages ships, and say which ship none', () => {
        for (const [dir, { name }] of mermaidTree()) {
            const files = licenceFiles(dir);

            if (name.startsWith('@types/')) {
                continue;
            }

            if (files.length === 0) {
                expect(notices).toMatch(new RegExp(`- \`${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}\` [^\\n]*ships no licence file`));
            }

            for (const file of files) {
                expect(notices).toContain(readFileSync(file, 'utf8').trim());
            }
        }
    });

    it('are written into the build, where a release ships them', () => {
        const dir = folder();

        afterBuild(dir, ROOT);

        expect(readFileSync(join(dir, 'THIRD_PARTY_NOTICES.md'), 'utf8')).toBe(notices);

        // tsup.config.ts loads esbuild, which cannot run in the tests' page, so its text is read.
        const build = readFileSync(join(ROOT, 'tsup.config.ts'), 'utf8');

        expect(build).toContain("import { afterBuild, raw } from './scripts/build-output.mjs';");
        expect(build).toContain('esbuildPlugins: [raw],');
        expect(build).toContain("onSuccess: async () => afterBuild('dist', process.cwd()),");

        const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { files: string[] };

        expect(manifest.files).toContain('dist');
    });

    it('are named in the README, with each licence they hold', () => {
        const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
        const licences = new Set(
            bundledPackages(ROOT)
                .filter(({ licence }) => licence !== NOT_DECLARED)
                .flatMap(({ licence }) => licence.replace(/[()]/g, '').split(/ OR | AND /)),
        );

        expect(readme).toContain('dist/THIRD_PARTY_NOTICES.md');

        for (const licence of licences) {
            expect(readme).toContain(licence);
        }
    });
});
