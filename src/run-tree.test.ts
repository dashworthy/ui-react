import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as api from './run-tree';

const root = resolve(__dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const exported = Object.keys(JSON.parse(read('package.json')).exports as Record<string, string>);

describe('run-tree entry', () => {
    /*
     | The entry holds the view and the types it takes, and no helpers: the
     | shared module stays internal until an app needs one of its helpers.
     */
    it('exports exactly the run tree', () => {
        expect(Object.keys(api).sort()).toEqual(['RunTree']);
        expect(typeof api.RunTree).toBe('function');
    });
});

/*
 | The run views are generic: their stories, fixtures, tests and code name
 | no app that uses them, but "the host" or "the server". These are the
 | apps' names this guard looks for.
 */
describe('the run views’ words', () => {
    it('name no app that uses them', () => {
        const apps = /\b(?:Mill|Loom)\b/;
        const named = ['src/components/runs', 'src/lib/runs']
            .flatMap((folder) => readdirSync(resolve(root, folder)).map((file) => `${folder}/${file}`))
            .filter((path) => apps.test(read(path)));

        expect(named).toEqual([]);
    });

    /*
     | The README and the model's types name only the views that exist; any
     | other is said, in the same sentence, to be planned.
     */
    it.each([
        ['README.md', (text: string) => text.slice(text.indexOf('## Run views'), text.indexOf('\n## ', text.indexOf('## Run views') + 1))],
        ['src/lib/runs/types.ts', (text: string) => text],
    ])('name in %s only the views that exist, or say they are planned', (path, section) => {
        const sentences = section(read(path))
            .replace(/\s+/g, ' ')
            .split(/(?<=[.:])\s+|-{3,}/);
        const unmarked = sentences.flatMap((sentence) =>
            [...sentence.matchAll(/`?\.\/([a-z-]+)`?/g)]
                .map(([, entry]) => `./${entry}`)
                .filter((entry) => !exported.includes(entry) && !/\bplanned\b/i.test(sentence))
                .map((entry) => `${entry} in "${sentence.trim().slice(0, 80)}"`),
        );

        expect(unmarked).toEqual([]);
    });
});
