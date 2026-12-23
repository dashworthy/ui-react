import { composeStories } from '@storybook/react-vite';
import { compile, optimize } from '@tailwindcss/node';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { choiceText, OutputLine, TerminalPrefix, TerminalWindow, typed } from './terminal';
import * as terminalStories from './terminal.stories';

/** The text a screen reader reads: without aria-hidden parts, and without invisible ones. */
function spoken(element: Element): string {
    if (element.getAttribute('aria-hidden') === 'true' || element.classList.contains('invisible')) {
        return '';
    }

    return Array.from(element.childNodes)
        .map((node) => (node.nodeType === Node.TEXT_NODE ? (node.textContent ?? '') : node instanceof Element ? spoken(node) : ''))
        .join('');
}

describe('TerminalWindow', () => {
    it('is a named group, not a landmark', () => {
        render(
            <TerminalWindow title="zsh" label="A terminal">
                <pre>loom</pre>
            </TerminalWindow>,
        );

        expect(screen.queryByRole('region')).toBeNull();
        expect(screen.getByRole('group', { name: 'A terminal' })).toHaveTextContent('loom');
    });

    it('marks itself not-prose, so an article leaves it as it is', () => {
        render(
            <TerminalWindow label="A terminal">
                <pre>loom</pre>
            </TerminalWindow>,
        );

        expect(screen.getByRole('group', { name: 'A terminal' })).toHaveClass('not-prose');
    });

    it('paints its window and bar from the --docs-terminal tokens', () => {
        render(
            <TerminalWindow title="zsh" label="A terminal">
                <pre>loom</pre>
            </TerminalWindow>,
        );

        const window = screen.getByRole('group', { name: 'A terminal' });
        const bar = screen.getByText('zsh').parentElement as HTMLElement;

        expect(window).toHaveClass('bg-docs-terminal');
        expect(bar).toHaveClass('bg-docs-terminal-bar');
        expect([window, bar].map((element) => element.className).join(' ')).not.toMatch(/bg-\[#/);
    });

    it('centres its title over the whole bar when it has no tabs or actions', () => {
        render(
            <TerminalWindow title="zsh" label="A terminal">
                <pre>loom</pre>
            </TerminalWindow>,
        );

        expect(screen.getByText('zsh')).toHaveClass('absolute', 'inset-x-0', 'text-center');
        // Always shown: nothing else is on the bar.
        expect(screen.getByText('zsh')).not.toHaveClass('hidden');
    });

    it.each([
        ['tabs', { tabs: <span>npm</span> }],
        ['actions', { actions: <button type="button">Copy</button> }],
        ['tabs and actions', { tabs: <span>npm</span>, actions: <button type="button">Copy</button> }],
    ])('puts its title in the flow, after the tabs, where it shortens to fit, when it has %s', (_, parts) => {
        render(
            <TerminalWindow title="zsh" label="A terminal" {...parts}>
                <pre>loom</pre>
            </TerminalWindow>,
        );

        const title = screen.getByText('zsh');
        const slot = title.parentElement as HTMLElement;

        // In the flow, its slot takes the room the tabs and actions leave, so it never draws over them.
        expect(slot).toHaveClass('@container', 'min-w-0', 'flex-1');
        expect(slot).not.toHaveClass('absolute');
        expect(title).toHaveClass('truncate', 'text-center');
        // It shows only when its slot has room for a short title, such as `zsh`, or the start of a long one:
        // on a phone, beside three tabs and Copy, it is hidden, not cut to a sliver of a letter.
        expect(title).toHaveClass('hidden', '@[2rem]:block');

        if ('tabs' in parts) {
            expect(screen.getByText('npm').compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        }
    });
});

describe("the title's slot", () => {
    it('is a container whose title Tailwind shows only from 2rem wide', async () => {
        render(
            <TerminalWindow title="zsh" label="A terminal" tabs={<span>npm</span>} actions={<button type="button">Copy</button>}>
                <pre>loom</pre>
            </TerminalWindow>,
        );

        const title = screen.getByText('zsh');
        const compiler = await compile("@import 'tailwindcss';\n", { base: __dirname, onDependency: () => {} });
        const css = optimize(compiler.build([...(title.parentElement?.classList ?? []), ...title.classList])).code;

        expect(css).toMatch(/\.\\@container \{\s*container-type: inline-size;/);
        expect(css).toMatch(/\.hidden \{\s*display: none;/);
        expect(css).toMatch(/@container \(min-width: 2rem\) \{\s*\.\\@\\\[2rem\\\]\\:block \{\s*display: block;/);
    });
});

describe('the WithTabsAndActions story', () => {
    it('shows the selected tab\'s command, in a panel the selected tab labels and every tab controls', async () => {
        const { WithTabsAndActions } = composeStories(terminalStories);

        render(<WithTabsAndActions />);

        const tabs = within(screen.getByRole('tablist')).getAllByRole('tab');

        for (const [n, command] of ['npm i @dashworthy/ui-react', 'pnpm add @dashworthy/ui-react', 'yarn add @dashworthy/ui-react'].entries()) {
            await userEvent.click(tabs[n]);

            const panel = screen.getByRole('tabpanel');

            expect(tabs[n]).toHaveAttribute('aria-selected', 'true');
            expect(panel).toHaveAttribute('aria-labelledby', tabs[n].id);
            expect(panel).toHaveAccessibleName(tabs[n].textContent ?? '');
            expect(panel).toHaveTextContent(command);

            for (const tab of tabs) {
                expect(tab).toHaveAttribute('aria-controls', panel.id);
            }
        }
    });
});

describe('the prefixes', () => {
    it("hides an output line's ⎿ lead-in from screen readers", () => {
        const { container } = render(<OutputLine text="r-12 waits at plan" first />);

        expect(container.textContent).toContain('⎿');
        expect(spoken(container)).toBe('r-12 waits at plan');
    });

    it('draws an output line with a choice of 100,000 answers after loom gate without running out of stack', () => {
        const text = `loom gate ${'a|'.repeat(100_000)}a`;

        expect(() => renderToStaticMarkup(<OutputLine text={text} first />)).not.toThrow();
    });

    it('draws the ⎿ lead-in and the indent of later output lines in cells of the same fixed width', () => {
        const { container } = render(
            <pre>
                <OutputLine text="r-12 waits at plan" first />
                <OutputLine text="r-13 waits at build" first={false} />
            </pre>,
        );
        const [lead, indent] = Array.from(container.querySelectorAll('[aria-hidden="true"]'));

        // The ⎿ may come from a fallback font wider than the code font, so the cell, not the text, sets the width.
        expect(lead.textContent).toHaveLength(indent.textContent?.length ?? 0);
        expect(lead).toHaveClass('w-[5ch]', 'flex-none');
        expect(indent).toHaveClass('w-[5ch]', 'flex-none');
    });

    it('hides a prefix such as $ or ⏺ from screen readers, and from a copy', () => {
        const { container } = render(
            <p>
                <TerminalPrefix className="text-sky-300">$ </TerminalPrefix>
                loom next
            </p>,
        );

        expect(container.textContent).toBe('$ loom next');
        expect(spoken(container)).toBe('loom next');
        expect(screen.getByText('$')).toHaveClass('select-none', 'text-sky-300');
    });

    it("hides a choice's ❯ from screen readers, and says which is chosen", () => {
        const { container } = render(
            <>
                <p>{choiceText(false, 0, 'Approve')}</p>
                <p>{choiceText(true, 1, 'Reject')}</p>
            </>,
        );
        const [approve, reject] = Array.from(container.querySelectorAll('p'));

        expect(reject.textContent).toContain('❯ 2. Reject');
        expect(spoken(approve)).toBe('1. Approve');
        expect(spoken(reject)).toBe('2. Reject (chosen)');
    });
});

describe('typed', () => {
    it('gives screen readers the whole line while it types', () => {
        const { container } = render(<p>{typed([{ text: 'loom ', colour: 'name' }, { text: 'next', colour: 'subcommand' }], 3)}</p>);

        expect(spoken(container)).toBe('loom next');
        expect(screen.getByText('loo').closest('[aria-hidden="true"]')).not.toBeNull();
    });
});
