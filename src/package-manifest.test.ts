import { execFileSync, execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Options } from 'tsup';
import { describe, expect, it, vi } from 'vitest';
import { GIT_INSTALL_FILES, RELEASE_FILES } from '../scripts/release-tarball.mjs';
import tsupConfig from '../tsup.config';

// defineConfig returns its argument; loading the real tsup (esbuild) fails under jsdom.
vi.mock('tsup', () => ({ defineConfig: (options: unknown) => options }));

interface Manifest {
    private?: boolean;
    exports: Record<string, unknown>;
    files?: string[];
    scripts?: Record<string, string>;
    publishConfig?: Record<string, string>;
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    peerDependenciesMeta?: Record<string, { optional?: boolean }>;
    devDependencies?: Record<string, string>;
    devEngines?: { runtime?: { name?: string; version?: string; onFail?: string } };
}

const manifest = JSON.parse(
    readFileSync(resolve(__dirname, '../package.json'), 'utf8'),
) as Manifest;

const npmrc = readFileSync(resolve(__dirname, '../.npmrc'), 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));

describe('package manifest', () => {
    it('maps the headless entry to its built files', () => {
        expect(manifest.exports['./headless']).toEqual({
            types: './dist/headless.d.ts',
            import: './dist/headless.js',
        });
    });

    it('maps the versions entry to its built files', () => {
        expect(manifest.exports['./versions']).toEqual({
            types: './dist/versions.d.ts',
            import: './dist/versions.js',
        });
    });

    it('maps the problems entry to its built files', () => {
        expect(manifest.exports['./problems']).toEqual({
            types: './dist/problems.d.ts',
            import: './dist/problems.js',
        });
    });

    it('maps the code and diff entries to their built files', () => {
        expect(manifest.exports['./code']).toEqual({ types: './dist/code.d.ts', import: './dist/code.js' });
        expect(manifest.exports['./diff']).toEqual({ types: './dist/diff.d.ts', import: './dist/diff.js' });
    });

    it('maps the branch-graph entry to its built files', () => {
        expect(manifest.exports['./branch-graph']).toEqual({
            types: './dist/branch-graph.d.ts',
            import: './dist/branch-graph.js',
        });
    });

    it('maps the run-tree entry to its built files', () => {
        expect(manifest.exports['./run-tree']).toEqual({
            types: './dist/run-tree.d.ts',
            import: './dist/run-tree.js',
        });
    });

    it('maps the time-split entry to its built files', () => {
        expect(manifest.exports['./time-split']).toEqual({
            types: './dist/time-split.d.ts',
            import: './dist/time-split.js',
        });
    });

    it('maps the lanes entry to its built files', () => {
        expect(manifest.exports['./lanes']).toEqual({
            types: './dist/lanes.d.ts',
            import: './dist/lanes.js',
        });
    });

    it('maps the handoff entry to its built files', () => {
        expect(manifest.exports['./handoff']).toEqual({
            types: './dist/handoff.d.ts',
            import: './dist/handoff.js',
        });
    });

    it('maps the sequence entry to its built files', () => {
        expect(manifest.exports['./sequence']).toEqual({
            types: './dist/sequence.d.ts',
            import: './dist/sequence.js',
        });
    });

    it('maps the timeline entry to its built files', () => {
        expect(manifest.exports['./timeline']).toEqual({
            types: './dist/timeline.d.ts',
            import: './dist/timeline.js',
        });
    });

    it('maps the run-timeline entry to its built files', () => {
        expect(manifest.exports['./run-timeline']).toEqual({
            types: './dist/run-timeline.d.ts',
            import: './dist/run-timeline.js',
        });
    });

    it('maps the inbox entry to its built files', () => {
        expect(manifest.exports['./inbox']).toEqual({
            types: './dist/inbox.d.ts',
            import: './dist/inbox.js',
        });
    });

    it('maps the crew entry to its built files', () => {
        expect(manifest.exports['./crew']).toEqual({
            types: './dist/crew.d.ts',
            import: './dist/crew.js',
        });
    });

    it('maps the fleet entry to its built files', () => {
        expect(manifest.exports['./fleet']).toEqual({
            types: './dist/fleet.d.ts',
            import: './dist/fleet.js',
        });
    });

    it('maps the markdown entry to its built files', () => {
        expect(manifest.exports['./markdown']).toEqual({
            types: './dist/markdown.d.ts',
            import: './dist/markdown.js',
        });
    });

    it('names no other dashworthy package', () => {
        const names = [
            ...Object.keys(manifest.dependencies ?? {}),
            ...Object.keys(manifest.peerDependencies ?? {}),
            ...Object.keys(manifest.devDependencies ?? {}),
        ];

        expect(names.filter((name) => name.startsWith('@dashworthy/'))).toEqual([]);
    });

    // useEffectEvent, which the data hook, the grid and its views use, is stable only from React 19.2.
    it.each(['react', 'react-dom'])('needs %s 19.2.0 or later', (name) => {
        const range = manifest.peerDependencies?.[name] ?? '';
        const lowest = /^(?:>=|\^|~)?\s*(\d+)\.(\d+)\.(\d+)$/.exec(range.trim());

        expect(lowest, `${name} peer range "${range}" has one lowest version`).not.toBeNull();

        const [major, minor] = lowest!.slice(1).map(Number);

        expect(
            major > 19 || (major === 19 && minor >= 2),
            `${name} peer range "${range}" allows versions before 19.2.0`,
        ).toBe(true);
    });

    // Only docs.css loads it, and it brings postcss-selector-parser 6.0.10 and its two audit advisories.
    it('leaves @tailwindcss/typography to the sites that import docs.css, as an optional peer', () => {
        const name = '@tailwindcss/typography';

        expect(Object.keys(manifest.dependencies ?? {})).not.toContain(name);
        expect(manifest.peerDependencies?.[name]).toMatch(/^\^0\.5\.\d+$/);
        expect(manifest.peerDependenciesMeta?.[name]).toEqual({ optional: true });
        expect(manifest.devDependencies?.[name]).toBe(manifest.peerDependencies?.[name]);
    });

    /* The README's table of entries, above Install, has a row for each entry the package exports. */
    it('lists every exported entry in the README', () => {
        const readme = readFileSync(resolve(__dirname, '../README.md'), 'utf8');
        const table = readme.slice(0, readme.indexOf('\n## Install'));
        const missing = Object.keys(manifest.exports).filter(
            (key) => !table.includes(`| \`@dashworthy/ui-react${key.slice(1)}\` |`),
        );

        expect(missing).toEqual([]);
    });

    it('builds every exported module from a tsup entry', () => {
        const entries = (tsupConfig as Options).entry as string[];
        const built = Object.values(manifest.exports)
            .filter((target): target is { import: string } => typeof target === 'object' && target !== null)
            .map((target) => target.import.replace(/^\.\/dist\/(.+)\.js$/, 'src/$1.ts'));

        expect(built).toContain('src/headless.ts');
        expect(built).toContain('src/versions.ts');
        expect(built).toContain('src/branch-graph.ts');
        expect(built).toContain('src/run-tree.ts');
        expect(built).toContain('src/time-split.ts');
        expect(built).toContain('src/lanes.ts');
        expect(built).toContain('src/handoff.ts');
        expect(built).toContain('src/sequence.ts');
        expect(built).toContain('src/timeline.ts');
        expect(built).toContain('src/run-timeline.ts');
        expect(built).toContain('src/inbox.ts');
        expect(built).toContain('src/fleet.ts');
        expect(built).toContain('src/markdown.ts');
        expect(built.filter((source) => !entries.includes(source))).toEqual([]);
    });
});

// An app can install the package from git, pinned to a commit. npm packs a git dependency by "files", as it packs a
// release. The package has no prepare, so no npm builds dist/ there, and the app reads src/.
describe('an install from git', () => {
    const root = resolve(__dirname, '..');

    it('holds every file git has under src/, and the Storybook fake adapter', () => {
        const tracked = execFileSync('git', ['ls-files', '-z', '--', 'src', '.storybook/fake-adapter.ts'], { cwd: root, encoding: 'utf8' })
            .split('\0')
            .filter((path) => path !== '');
        // npm 10 and 11 print a list of packs, and npm 12 an object keyed by the package's name.
        const packs = JSON.parse(
            execSync('npm pack --dry-run --json --ignore-scripts', { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
        ) as { files: { path: string }[] }[] | Record<string, { files: { path: string }[] }>;
        const [pack] = Array.isArray(packs) ? packs : Object.values(packs);
        const packed = new Set(pack.files.map((file) => file.path));

        expect(tracked).toEqual(expect.arrayContaining(['src/index.ts', 'src/grid.ts', 'src/theme.css', '.storybook/fake-adapter.ts']));
        expect(tracked.filter((path) => !packed.has(path))).toEqual([]);
        // npm pack takes a second or two alone, and passed 20s on a busy machine.
    }, 60_000);

    // npm 10 and earlier run a git dependency's prepare whatever ignore-scripts says, and npm pack runs it too, so a
    // prepare would run the package's build, and its tsup.config.ts, on the app's machine. With none, an install from
    // git runs none of the package's code. The release builds dist/ itself: npm test runs npm run build.
    it('has no prepare or install script, and the release builds dist/ in npm test', () => {
        expect(['preinstall', 'install', 'postinstall', 'prepare'].filter((name) => manifest.scripts?.[name] !== undefined)).toEqual([]);
        expect(manifest.scripts?.build).toBe('tsup');
        expect(manifest.scripts?.test?.split(' && ')).toContain('npm run build');
    });
});

describe('publishing', () => {
    // The release checks every file in the tarball outside dist/ against git, and refuses any it did not read. It
    // leaves out what npm packs only for an install from git.
    it('reads from git every file outside dist/ that "files" names, so a release can hold it, or leaves it out', () => {
        expect((manifest.files ?? []).filter((path) => path !== 'dist' && !RELEASE_FILES.includes(path) && !GIT_INSTALL_FILES.includes(path))).toEqual([]);
    });

    it('publishes to GitHub Packages', () => {
        expect(manifest.publishConfig?.registry).toBe('https://npm.pkg.github.com');
    });

    // npm refuses to publish a private package whatever ignore-scripts says, so a plain npm publish fails closed.
    it('keeps "private": true, so a plain npm publish refuses', () => {
        expect(manifest.private).toBe(true);
    });

    // npm runs prepublishOnly before it packs, so a plain npm publish stops at once with what to run instead.
    it('refuses a plain npm publish in prepublishOnly', () => {
        expect(manifest.scripts?.prepublishOnly).toBe('node scripts/release-guard.mjs prepublish');
    });

    // npm run puts node_modules/.bin first on PATH, so a dependency's git, docker or node would run
    // beside the write token. A release from a machine is node scripts/release.mjs in a fresh clone.
    it('has no npm script that releases', () => {
        expect(Object.entries(manifest.scripts ?? {}).filter(([name, command]) => /release/.test(name) || /scripts\/release\.mjs/.test(command))).toEqual([]);
    });

    // The scope's registry wins over the registry setting and --registry. The release scripts also pass it on npm's command line, which publishConfig cannot override.
    it("maps the @dashworthy scope to GitHub Packages in the repository's .npmrc", () => {
        expect(npmrc).toContain('@dashworthy:registry=https://npm.pkg.github.com');
    });

    it('sends a token to GitHub Packages and to no other registry', () => {
        const tokens = npmrc.filter((line) => /_authToken|_auth\b|_password/.test(line));

        expect(tokens).toEqual(['//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}']);
    });

    // jsdom 31 needs 22.22.2 on Node 22 and 24.15.0 on Node 24, and vitest, vite and tsup need less. Only developing here runs them: an app installs dist/, or reads src/.
    it('asks of the Node a developer runs for 22.22.2 or later on 22, or 24.15.0 or later on 24, and stops an install on another', () => {
        expect(manifest.devEngines?.runtime).toEqual({ name: 'node', version: '^22.22.2 || ^24.15.0', onFail: 'error' });
    });
});
