import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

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

    it('names no other dashworthy package', () => {
        const names = [
            ...Object.keys(manifest.dependencies ?? {}),
            ...Object.keys(manifest.peerDependencies ?? {}),
            ...Object.keys(manifest.devDependencies ?? {}),
        ];

        expect(names.filter((name) => name.startsWith('@dashworthy/'))).toEqual([]);
    });
});
