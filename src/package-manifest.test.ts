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

    it('maps the run-tree entry to its built files', () => {
        expect(manifest.exports['./run-tree']).toEqual({
            types: './dist/run-tree.d.ts',
            import: './dist/run-tree.js',
        });
    });

    it('maps the run-timeline entry to its built files', () => {
        expect(manifest.exports['./run-timeline']).toEqual({
            types: './dist/run-timeline.d.ts',
            import: './dist/run-timeline.js',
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

    it('builds every exported module from a tsup entry', () => {
        const entries = (tsupConfig as Options).entry as string[];
        const built = Object.values(manifest.exports)
            .filter((target): target is { import: string } => typeof target === 'object' && target !== null)
            .map((target) => target.import.replace(/^\.\/dist\/(.+)\.js$/, 'src/$1.ts'));

        expect(built).toContain('src/headless.ts');
        expect(built).toContain('src/run-tree.ts');
        expect(built).toContain('src/run-timeline.ts');
        expect(built.filter((source) => !entries.includes(source))).toEqual([]);
    });
});
