import { act } from '@testing-library/react';
import type { ReactElement } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { vi } from 'vitest';

/*
 * For tests: renders a part on the server, as a static docs site would, then
 * hydrates that HTML in the browser, and gives back what React said went
 * wrong on the way: a server render that throws, or HTML the browser's first
 * render does not match.
 */
export async function serverThenHydrate(ui: ReactElement): Promise<{
    html: string;
    container: HTMLElement;
    problems: string[];
    unmount: () => void;
}> {
    const problems: string[] = [];
    const html = renderToString(ui);
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.append(container);

    const error = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
        problems.push(args.map(String).join(' '));
    });
    let root: ReturnType<typeof hydrateRoot> | undefined;

    try {
        await act(async () => {
            root = hydrateRoot(container, ui, {
                onRecoverableError: (cause) => problems.push(String(cause)),
            });
        });
    } finally {
        error.mockRestore();
    }

    return {
        html,
        container,
        problems,
        unmount: () => {
            act(() => root?.unmount());
            container.remove();
        },
    };
}
