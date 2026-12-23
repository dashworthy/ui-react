import { readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';

import { inShadow } from './test-shadow';

/*
 * The docs components inside a shadow root, as a site that holds its docs in
 * a web component draws them. There `document.activeElement` is the shadow
 * host, not the focused element, so a docs source reads the root node's
 * `activeElement`, or the event's target, instead.
 */

/** The docs' own sources, with no tests and no stories. */
function docsSources(): string[] {
    return ['components/docs', 'lib/docs'].flatMap((folder) =>
        readdirSync(resolve(__dirname, folder))
            .filter((name) => /\.tsx?$/.test(name) && !/\.(test|test-d|stories)\./.test(name))
            .map((name) => resolve(__dirname, folder, name)),
    );
}

/** Each read of `document.activeElement` in a source's code, not its comments, as `file:line`. */
function activeElementReads(name: string, text: string): string[] {
    const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const found: string[] = [];
    const visit = (node: ts.Node): void => {
        if (
            ts.isPropertyAccessExpression(node) &&
            node.name.text === 'activeElement' &&
            /(^|\.)(document|ownerDocument)$/.test(node.expression.getText(file))
        ) {
            found.push(`${name}:${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1}`);
        }

        ts.forEachChild(node, visit);
    };

    visit(file);

    return found;
}

afterEach(() => document.body.replaceChildren());

describe('the docs components in a shadow root', () => {
    it('gives a test a mount point inside an open shadow root, where document.activeElement is the host', () => {
        const { host, shadow, mount } = inShadow();
        const button = document.createElement('button');

        mount.append(button);
        button.focus();

        expect(host.isConnected).toBe(true);
        expect(host.shadowRoot).toBe(shadow);
        expect(shadow.activeElement).toBe(button);
        expect(document.activeElement).toBe(host);
    });

    it('finds a read of document.activeElement in code, and not in a comment', () => {
        const probe = [
            'const focused = document.activeElement;',
            '// document.activeElement is the host in a shadow root.',
            'const inRoot = (node.getRootNode() as ShadowRoot).activeElement;',
            'const other = element.ownerDocument.activeElement;',
        ].join('\n');

        expect(activeElementReads('probe.tsx', probe)).toEqual(['probe.tsx:1', 'probe.tsx:4']);
    });

    it('reads no document.activeElement in the docs sources, which is the host in a shadow root', () => {
        const reads = docsSources().flatMap((path) => activeElementReads(relative(__dirname, path), readFileSync(path, 'utf8')));

        expect(reads).toEqual([]);
    });
});
