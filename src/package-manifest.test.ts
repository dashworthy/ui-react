import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Options } from 'tsup';
import { describe, expect, it, vi } from 'vitest';
import tsupConfig from '../tsup.config';

// defineConfig returns its argument; loading the real tsup (esbuild) fails under jsdom.
vi.mock('tsup', () => ({ defineConfig: (options: unknown) => options }));

interface Manifest {
    exports: Record<string, unknown>;
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    peerDependenciesMeta?: Record<string, { optional?: boolean }>;
    devDependencies?: Record<string, string>;
}

const manifest = JSON.parse(
    readFileSync(resolve(__dirname, '../package.json'), 'utf8'),
) as Manifest;

describe('package manifest', () => {
    it('maps the headless entry to its built files', () => {
        expect(manifest.exports['./headless']).toEqual({
            types: './dist/headless.d.ts',
            import: './dist/headless.js',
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

    it('builds every exported module from a tsup entry', () => {
        const entries = (tsupConfig as Options).entry as string[];
        const built = Object.values(manifest.exports)
            .filter((target): target is { import: string } => typeof target === 'object' && target !== null)
            .map((target) => target.import.replace(/^\.\/dist\/(.+)\.js$/, 'src/$1.ts'));

        expect(built).toContain('src/headless.ts');
        expect(built.filter((source) => !entries.includes(source))).toEqual([]);
    });
});
