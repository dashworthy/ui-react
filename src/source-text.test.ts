import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 | Bidirectional controls and marks, written raw, make code read other than
 | it runs: an override reverses the rest of its line in an editor or a
 | diff, and the marks and isolates are invisible ("trojan source",
 | CVE-2021-42574). The source writes each as a \u escape instead. This
 | file's own class is written with escapes, so it passes itself.
 */
const RAW = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/;
const SOURCE = /\.(ts|tsx|js|mjs|css|md|mdx|json)$/;
const ROOT = resolve(__dirname, '..');

function sourceFiles(dir: string): string[] {
    if (!existsSync(dir)) {
        return [];
    }

    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);

        return statSync(path).isDirectory() ? sourceFiles(path) : SOURCE.test(name) ? [path] : [];
    });
}

describe('source text', () => {
    it('writes bidirectional controls and marks as \\u escapes, never raw', () => {
        const files = [...sourceFiles(join(ROOT, 'src')), ...sourceFiles(join(ROOT, 'scripts')), join(ROOT, 'README.md')];
        const raw = files.flatMap((file) =>
            readFileSync(file, 'utf8')
                .split('\n')
                .flatMap((line, i) => (RAW.test(line) ? [`${relative(ROOT, file)}:${i + 1}`] : [])),
        );

        expect(raw).toEqual([]);
    });
});
