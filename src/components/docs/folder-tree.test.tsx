import { compile, optimize } from '@tailwindcss/node';
import { act, render, screen, within } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { lastObserver, stubIntersectionObserver } from '../../lib/docs/fake-intersection-observer';
import { parseTree } from '../../lib/docs/tree-spec';
import { LONGEST_PLAY_MS } from '../../lib/docs/use-scroll-in';
import { FolderTree } from './folder-tree';

const loomFolder = [
    'caption: fig. 2 — the .loom folder',
    '.loom/',
    '  .gitignore  # holds *, so git ignores the runs',
    '  store/  # the run store: one SQLite file',
    '  runs/',
    '    r-0001/',
    "      run.json  # the run's id, title and flow",
    '      output/  # the logs of command stages',
].join('\n');

/** A row of the tree, by its name. */
function row(name: string): HTMLElement {
    return screen.getByText(name).closest('.flex.items-stretch') as HTMLElement;
}

/** The name of the folder whose list holds a row, or null for a row in no folder's list. */
function folderOf(name: string): string | null {
    const folder = screen.getByText(name).closest('li')?.parentElement?.closest('li');

    return folder?.querySelector(':scope > .flex.items-stretch .flex.items-center')?.textContent ?? null;
}

/**
 * The rules of the CSS Tailwind builds for every class in an element that
 * read --tw-border-style: only Tailwind's @property rules set it, and a
 * shadow root does not register them, so such a border does not show there.
 */
async function bordersOnATailwindVariable(root: Element): Promise<string[]> {
    const classes = [root, ...root.querySelectorAll('*')].flatMap((element) => (element.getAttribute('class') ?? '').split(/\s+/));
    const compiler = await compile("@import 'tailwindcss';\n@import '../../theme.css';\n", { base: __dirname, onDependency: () => {} });
    const css = optimize(compiler.build([...new Set(classes)].filter(Boolean))).code;

    return [...css.matchAll(/([^{};]+)\{[^{}]*var\(\s*--tw-border-style\s*\)/g)].map((match) => match[1].trim());
}

describe('FolderTree', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('draws each row in a figure with its caption', () => {
        render(<FolderTree source={loomFolder} />);

        // A figure with a caption is named by it.
        const figure = screen.getByRole('figure', { name: '[ fig. 2 — the .loom folder ]' });

        for (const name of ['.loom/', '.gitignore', 'store/', 'runs/', 'r-0001/', 'run.json', 'output/']) {
            expect(within(figure).getByText(name)).toBeInTheDocument();
        }
    });

    it('shows each note beside its row', () => {
        render(<FolderTree source={loomFolder} />);

        expect(within(row('store/')).getByText('the run store: one SQLite file')).toBeInTheDocument();
        expect(within(row('runs/')).queryByText(/./, { selector: '.font-sans' })).toBeNull();
    });

    it("lists each row in its folder's list, so a screen reader hears which folder holds it", () => {
        render(<FolderTree source={'loom/\n  flows/\n    default.yaml\n  config.yaml'} />);

        expect(folderOf('flows/')).toBe('loom/');
        expect(folderOf('default.yaml')).toBe('flows/');
        expect(folderOf('config.yaml')).toBe('loom/');
        expect(folderOf('loom/')).toBeNull();
        expect(screen.getAllByRole('list')).toHaveLength(3);
    });

    it('works its guides out once, not again on each frame of the scroll-in', () => {
        vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
        stubIntersectionObserver();

        // A folder of 60 files, whose rows count each time they are read.
        let reads = 0;
        const rows = new Proxy(
            Array.from({ length: 60 }, (_, n) => ({ depth: n === 0 ? 0 : 1, name: n === 0 ? 'loom/' : `f${n}` })),
            {
                get(target, key, receiver) {
                    if (typeof key === 'string' && /^\d+$/.test(key)) {
                        reads += 1;
                    }

                    return Reflect.get(target, key, receiver);
                },
            },
        );

        render(<FolderTree spec={{ caption: null, rows }} />);
        lastObserver().report({ ratio: 0 });
        lastObserver().report({ ratio: 1 });
        reads = 0;
        act(() => vi.advanceTimersByTime(16));

        // A frame may read each row once; working the guides out again reads them about rows² times.
        expect(reads).toBeLessThanOrEqual(rows.length);
        expect(row('f1').style.opacity).not.toBe('1');
    });

    it('plays a tree of many rows whole within the longest play', () => {
        vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
        stubIntersectionObserver();

        // 160 rows, 70ms apart, would take 11.5s.
        const rows = Array.from({ length: 160 }, (_, n) => ({ depth: n === 0 ? 0 : 1, name: n === 0 ? 'loom/' : `f${n}` }));

        render(<FolderTree spec={{ caption: null, rows }} />);
        lastObserver().report({ ratio: 0 });
        lastObserver().report({ ratio: 1 });
        act(() => vi.advanceTimersByTime(16));

        expect(row('f159').style.opacity).toBe('0');

        // Before the longest play is up, and the figure is drawn whole anyway, the last row has played in.
        act(() => vi.advanceTimersByTime(LONGEST_PLAY_MS - 100));

        expect(row('f159').style.opacity).toBe('1');
    });

    it('draws each border with a style and width of its own, so it shows in a shadow root', async () => {
        const { container, unmount } = render(<FolderTree source={loomFolder} />);

        expect(await bordersOnATailwindVariable(container)).toEqual([]);
        unmount();

        const plain = render(<FolderTree source={'loom/\n   flows/'} />);

        expect(plain.container.querySelector('pre')).not.toBeNull();
        expect(await bordersOnATailwindVariable(plain.container)).toEqual([]);
    });

    it('draws the same tree on the server and in the page', async () => {
        const html = renderToString(<FolderTree source={loomFolder} />);
        const container = document.createElement('div');
        const errors: unknown[] = [];
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

        expect(html).toContain('the run store: one SQLite file');

        container.innerHTML = html;
        document.body.append(container);

        const root = await act(async () =>
            hydrateRoot(container, <FolderTree source={loomFolder} />, {
                onRecoverableError: (error) => errors.push(error),
            }),
        );

        try {
            expect(errors).toEqual([]);
            expect(consoleError).not.toHaveBeenCalled();
            expect(within(container).getByText('output/')).toBeInTheDocument();
        } finally {
            act(() => root.unmount());
            container.remove();
        }
    });

    it('draws a folder in ink and a file quieter', () => {
        render(<FolderTree source={loomFolder} />);

        expect(screen.getByText('store/')).toHaveClass('text-docs-ink');
        expect(screen.getByText('run.json')).toHaveClass('text-slate-600');
    });

    it('indents a row one guide a level', () => {
        render(<FolderTree source={loomFolder} />);

        // A spacer, then one guide a level, then the name.
        expect(row('.loom/').children).toHaveLength(2);
        expect(row('runs/').children).toHaveLength(3);
        expect(row('run.json').children).toHaveLength(5);
    });

    it("stops a last child's guide at its row, and runs a guide on past a row with siblings below", () => {
        render(<FolderTree source={loomFolder} />);

        const guide = (name: string) => row(name).children[row(name).children.length - 2].firstElementChild;

        // store/ has runs/ below it; output/ is the last in r-0001/.
        expect(guide('store/')).toHaveClass('inset-y-0');
        expect(guide('output/')).toHaveClass('top-0', 'h-[14px]');
    });

    it('takes a spec the host read itself', () => {
        render(<FolderTree spec={parseTree('loom/\n  flows/')!} />);

        expect(screen.getByRole('figure', { name: 'A folder tree' })).toHaveTextContent('flows/');
    });

    it('shows a source that does not parse as plain text', () => {
        const source = 'loom/\n   flows/';
        const { container } = render(<FolderTree source={source} />);

        expect(screen.queryByRole('figure')).toBeNull();
        expect(container.querySelector('pre')?.textContent).toBe(source);
    });

    it('stays still with no replay where it cannot play', () => {
        render(<FolderTree source={loomFolder} />);

        expect(screen.queryByRole('button', { name: 'Play the figure again' })).toBeNull();
        expect(row('runs/').style.opacity).toBe('1');
    });

    it('offers a replay where it can play', () => {
        stubIntersectionObserver();

        render(<FolderTree source={loomFolder} />);

        expect(screen.getByRole('button', { name: 'Play the figure again' })).toBeInTheDocument();
        // Drawn whole until the observer finds it out of view, then hidden until it plays.
        expect(row('runs/').style.opacity).toBe('1');

        lastObserver().report({ ratio: 0 });

        expect(row('runs/').style.opacity).toBe('0');
    });
});
