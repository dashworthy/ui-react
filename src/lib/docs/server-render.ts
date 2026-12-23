import { act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { vi } from 'vitest';

/*
 * For tests: a tree rendered on the server, then hydrated in the page as a
 * prerendered docs page is, with what React reported on the way.
 */

export type Hydrated = {
    /** The server's HTML. */
    html: string;
    /** The element the HTML was hydrated in, in the document. */
    container: HTMLElement;
    /** What React logged as an error, such as a hydration mismatch or a duplicate key. */
    errors: string[];
    /** The errors React recovered from by drawing the tree again on the client. */
    recovered: string[];
    root: Root;
};

/** Renders `tree` to HTML, puts it in the document and hydrates it. */
export async function serverThenHydrate(tree: ReactNode): Promise<Hydrated> {
    const html = renderToString(tree);
    const container = document.createElement('div');
    const errors: string[] = [];
    const recovered: string[] = [];
    const log = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
        errors.push(args.map(String).join(' '));
    });

    container.innerHTML = html;
    document.body.append(container);

    let root: Root | undefined;

    try {
        await act(async () => {
            root = hydrateRoot(container, tree, {
                onRecoverableError: (error) => recovered.push(String(error)),
            });
        });
    } finally {
        log.mockRestore();
    }

    return { html, container, errors, recovered, root: root! };
}
