import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { lastObserver, stubIntersectionObserver } from '../../lib/docs/fake-intersection-observer';
import { parseTree } from '../../lib/docs/tree-spec';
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

describe('FolderTree', () => {
    afterEach(() => {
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
