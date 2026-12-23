import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { below, LIGHT, textPairs, themeTokenClasses } from '../../lib/docs/colour-contrast';
import { serverThenHydrate } from '../../lib/docs/server-render';
import { resetStored } from '../../lib/docs/stored';
import { TAB_CHOICE_KEY } from '../../lib/docs/tab-choice';
import { CodeBlock } from './code-block';
import type { CodeTab } from './code-block';
import * as stories from './code-block.stories';

const listener: CodeTab[] = [
    {
        label: 'TypeScript',
        title: 'plugins/event-log/index.ts',
        lang: 'ts',
        code: "import type { LoomListener } from '@workflowable/loom/plugins'",
    },
    {
        label: 'JavaScript',
        title: 'plugins/event-log/index.js',
        lang: 'js',
        code: "import { appendFile } from 'node:fs/promises'",
    },
];

beforeEach(() => {
    window.localStorage.clear();
    resetStored();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('CodeBlock', () => {
    it('draws a block of one tab from its code and lang, under its file name', () => {
        render(
            <CodeBlock
                title="loom/flows/default.yaml"
                lang="yaml"
                code={'schemaVersion: loom/v1\nname: change'}
            />,
        );

        expect(screen.getByText('[ loom/flows/default.yaml ]')).toBeInTheDocument();
        expect(screen.getByText(/schemaVersion: loom\/v1/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
        expect(screen.queryByRole('tablist')).toBeNull();
    });

    it('copies the code as written, or only the commands of a console block', async () => {
        const user = userEvent.setup();
        const writeText = vi.spyOn(navigator.clipboard, 'writeText');

        render(
            <>
                <CodeBlock lang="yaml" code="name: change" />
                <CodeBlock
                    lang="text"
                    code={'$ loom validate\nloom/flows/default.yaml: no problems'}
                />
            </>,
        );

        const [yaml, shell] = screen.getAllByRole('button', { name: 'Copy' });
        await user.click(yaml!);
        await user.click(shell!);

        expect(writeText.mock.calls).toEqual([['name: change'], ['loom validate']]);
        expect(await screen.findAllByText('Copied')).toHaveLength(2);
    });

    it('draws a shell block as a terminal, and in a figure when it has a title', () => {
        render(
            <>
                <CodeBlock lang="sh" code="loom init" />
                <CodeBlock title="scripts/diff-size.sh" lang="sh" code="git diff --stat" />
            </>,
        );

        const [plain, titled] = screen.getAllByRole('group', { name: 'terminal' });
        const figure = screen.getByRole('figure', { name: '[ scripts/diff-size.sh ]' });

        expect(plain).toHaveTextContent('loom init');
        expect(figure).toHaveTextContent('[ scripts/diff-size.sh ]');
        expect(figure).toContainElement(titled!);
        expect(figure).not.toContainElement(plain!);
    });

    it("shows the chosen tab on every block that has it, and keeps the choice", async () => {
        const user = userEvent.setup();

        render(
            <>
                <CodeBlock tabs={listener} />
                <CodeBlock tabs={[...listener].reverse()} />
            </>,
        );

        const [first, second] = screen.getAllByRole('tablist');

        expect(within(first!).getByRole('tab', { name: 'TypeScript' })).toHaveAttribute(
            'aria-selected',
            'true',
        );
        expect(within(second!).getByRole('tab', { name: 'JavaScript' })).toHaveAttribute(
            'aria-selected',
            'true',
        );

        await user.click(within(first!).getByRole('tab', { name: 'JavaScript' }));

        expect(within(second!).getByRole('tab', { name: 'JavaScript' })).toHaveAttribute(
            'aria-selected',
            'true',
        );
        expect(JSON.parse(window.localStorage.getItem(TAB_CHOICE_KEY) ?? '[]')).toEqual([
            'JavaScript',
        ]);

        await user.click(within(second!).getByRole('tab', { name: 'TypeScript' }));

        expect(within(first!).getByRole('tab', { name: 'TypeScript' })).toHaveAttribute(
            'aria-selected',
            'true',
        );
        expect(JSON.parse(window.localStorage.getItem(TAB_CHOICE_KEY) ?? '[]')).toEqual([
            'TypeScript',
            'JavaScript',
        ]);
    });

    it("shows a tab's own file name in place of the block's", async () => {
        const user = userEvent.setup();

        render(<CodeBlock title="index" tabs={listener} />);

        expect(screen.getByText('[ plugins/event-log/index.ts ]')).toBeInTheDocument();

        await user.click(screen.getByRole('tab', { name: 'JavaScript' }));

        expect(screen.getByText('[ plugins/event-log/index.js ]')).toBeInTheDocument();
    });

    it('draws nothing without a tab', () => {
        const { container } = render(<CodeBlock tabs={[]} />);

        expect(container).toBeEmptyDOMElement();
    });
});

const shellTabs: CodeTab[] = [
    { label: 'npm', lang: 'console', code: '$ npm install @workflowable/loom' },
    { label: 'pnpm', lang: 'console', code: '$ pnpm add @workflowable/loom' },
];

/** Every focusable part of a block: its buttons, its tabs and its tab panels. */
const focusables = (container: HTMLElement) => [
    ...container.querySelectorAll<HTMLElement>('button, [role="tab"], [role="tabpanel"]'),
];

describe('CodeBlock focus', () => {
    it("rings a tab panel's block when the panel has focus, in the accent, on the page", () => {
        const { container } = render(
            <>
                <CodeBlock tabs={listener} />
                <CodeBlock tabs={shellTabs} />
            </>,
        );
        const panels = screen.getAllByRole('tabpanel');

        expect(panels).toHaveLength(2);

        for (const panel of panels) {
            expect(panel).toHaveAttribute('tabindex', '0');
            // The panel fills its dark block, so the ring goes round the block, outside it.
            const block = panel.closest('[class*="has-[[role=tabpanel]:focus-visible]"]');

            expect(block).not.toBeNull();
            expect(block?.className).toContain('has-[[role=tabpanel]:focus-visible]:outline-docs-accent');
            expect(block?.className).toContain('has-[[role=tabpanel]:focus-visible]:outline-offset-2');
            expect(block?.className).toContain('has-[[role=tabpanel]:focus-visible]:outline-solid');
        }

        expect(container).toBeTruthy();
    });

    it('rings every tab and button with the one solid accent ring, on white where the block is dark', () => {
        const { container } = render(
            <>
                <CodeBlock tabs={listener} />
                <CodeBlock tabs={shellTabs} />
                <CodeBlock title="loom/flows/default.yaml" lang="yaml" code="name: change" />
                <CodeBlock lang="yaml" code="name: change" />
                <CodeBlock lang="sh" code="loom init" />
            </>,
        );
        const controls = focusables(container).filter((element) => element.getAttribute('role') !== 'tabpanel');

        expect(controls.length).toBeGreaterThan(8);

        for (const control of controls) {
            const classes = control.className.split(/\s+/);

            expect(classes, control.textContent ?? '').toEqual(
                expect.arrayContaining([
                    'focus-visible:outline-2',
                    'focus-visible:outline-solid',
                    'focus-visible:outline-docs-accent',
                    // On the dark bar the accent is under 3:1, so the control turns white and the ring sits inside it.
                    'focus-visible:bg-white!',
                    'focus-visible:text-docs-ink!',
                    'focus-visible:-outline-offset-2',
                ]),
            );
            expect(classes.filter((name) => /ring|outline-(?!2$|solid$|docs-accent$|offset)/.test(name.split(':').at(-1) ?? ''))).toEqual([]);
        }
    });
});

describe('CodeBlock and the docs tokens', () => {
    it('draws its tabs in the docs colours, not the app theme, so dark mode leaves them alone', () => {
        const { container } = render(
            <>
                <CodeBlock tabs={listener} />
                <CodeBlock tabs={shellTabs} />
            </>,
        );

        expect(themeTokenClasses(container)).toEqual([]);
    });
});

describe('CodeBlock tabs', () => {
    it('names its list of tabs', () => {
        render(<CodeBlock tabs={listener} />);

        expect(screen.getByRole('tablist', { name: 'Show the code in' })).toBeInTheDocument();
    });

    it('lets a reader pick a tab without a label after another block chose a label', async () => {
        const user = userEvent.setup();
        window.localStorage.setItem(TAB_CHOICE_KEY, JSON.stringify(['TypeScript']));
        resetStored();

        render(
            <CodeBlock
                tabs={[
                    { label: 'TypeScript', lang: 'ts', code: 'export {}' },
                    { lang: 'yaml', code: 'name: change' },
                ]}
            />,
        );

        await user.click(screen.getByRole('tab', { name: 'Tab 2' }));

        expect(screen.getByRole('tab', { name: 'Tab 2' })).toHaveAttribute('aria-selected', 'true');
    });

    it('keeps each panel mounted, so a console tab types once, not each time a reader comes back', async () => {
        const user = userEvent.setup();

        render(<CodeBlock tabs={shellTabs} />);

        const first = screen.getByRole('tabpanel').querySelector('pre');

        await user.click(screen.getByRole('tab', { name: 'pnpm' }));
        await user.click(screen.getByRole('tab', { name: 'npm' }));

        expect(first).not.toBeNull();
        expect(screen.getByRole('tabpanel').querySelector('pre')).toBe(first);
    });
});

describe('CodeBlock Copy', () => {
    it('says Copy failed when the clipboard is not there, as on plain http', async () => {
        const user = userEvent.setup();
        vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue(undefined as unknown as Clipboard);

        render(<CodeBlock lang="yaml" code="name: change" />);
        await user.click(screen.getByRole('button', { name: 'Copy' }));

        expect(await screen.findByText('Copy failed')).toBeInTheDocument();
    });

    it('says Copy again when the tab changes', async () => {
        const user = userEvent.setup();
        vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();

        render(<CodeBlock tabs={listener} />);
        await user.click(screen.getByRole('button', { name: 'Copy' }));
        expect(await screen.findByText('Copied')).toBeInTheDocument();

        await user.click(screen.getByRole('tab', { name: 'JavaScript' }));

        expect(screen.queryByText('Copied')).toBeNull();
        expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    });

    it('shows Copy on a block without a title wherever the reader cannot hover, such as a tablet', () => {
        render(<CodeBlock lang="yaml" code="name: change" />);

        const copy = screen.getByRole('button', { name: 'Copy' });

        expect(copy.className).not.toContain('sm:opacity-0');
        expect(copy.className).toContain('[@media(hover:hover)]:opacity-0');
    });

    it('copies text written on Windows with plain line ends', async () => {
        const user = userEvent.setup();
        const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();

        render(<CodeBlock lang="yaml" code={'name: change\r\nat: leave\r\n'} />);
        await user.click(screen.getByRole('button', { name: 'Copy' }));

        expect(writeText).toHaveBeenCalledWith('name: change\nat: leave\n');
        expect(document.querySelector('code')?.textContent).not.toContain('\r');
    });
});

describe('CodeBlock colours', () => {
    it("keeps its title, tabs and Copy at 4.5:1 on the block's bar", () => {
        const { container } = render(
            <>
                <CodeBlock title="index" tabs={listener} />
                <CodeBlock title="loom/flows/default.yaml" lang="yaml" code="name: change" />
            </>,
        );
        const bars = [...container.querySelectorAll('.bg-docs-terminal-bar')];

        // A focused tab or Copy turns white, so its focused text sits on white, not on the bar.
        const pairs = bars
            .flatMap((bar) => textPairs(bar, ['docs-terminal-bar']))
            .map((pair) => (pair.name.endsWith('(focus-visible)') ? { ...pair, on: 'white' as const } : pair));

        expect(bars).toHaveLength(2);
        expect(pairs.some((pair) => pair.on === 'white')).toBe(true);
        expect(below(4.5, pairs)).toEqual([]);
    });

    it('keeps the focus ring at 3:1 on the page, the surface and white, and its text on white at 4.5:1', () => {
        expect(
            below(
                3,
                LIGHT.map((on) => ({ name: 'outline-docs-accent', colour: 'var(--docs-accent)', on })),
            ),
        ).toEqual([]);
        expect(below(4.5, [{ name: 'focused control', colour: 'var(--docs-ink)', on: 'white' }])).toEqual([]);
    });
});

describe('CodeBlock on the server', () => {
    it('renders on the server and hydrates without a mismatch, with a stored tab choice', async () => {
        window.localStorage.setItem(TAB_CHOICE_KEY, JSON.stringify(['JavaScript']));
        resetStored();

        const { container, errors, recovered, root } = await serverThenHydrate(
            <>
                <CodeBlock tabs={listener} />
                <CodeBlock tabs={shellTabs} />
                <CodeBlock title="scripts/diff-size.sh" lang="sh" code="git diff --stat" />
            </>,
        );

        expect(errors).toEqual([]);
        expect(recovered).toEqual([]);
        expect(container).toHaveTextContent('npm install @workflowable/loom');
        act(() => root.unmount());
        container.remove();
    });
});

describe('the code block package', () => {
    it('depends on Shiki core and its JavaScript engine, not the whole of shiki', () => {
        const manifest = JSON.parse(readFileSync(resolve(__dirname, '../../../package.json'), 'utf8')) as {
            dependencies: Record<string, string>;
        };

        expect(Object.keys(manifest.dependencies)).not.toContain('shiki');
        expect(Object.keys(manifest.dependencies)).toEqual(
            expect.arrayContaining(['@shikijs/core', '@shikijs/engine-javascript', '@shikijs/langs']),
        );
    });
});

describe('the code block stories', () => {
    const yaml = { YamlWithFileName: stories.YamlWithFileName, LongLine: stories.LongLine };

    it('start their YAML at the left edge, not indented as an excerpt', () => {
        for (const [name, story] of Object.entries(yaml)) {
            const lines = String(story.args?.code).split('\n');

            expect(Math.min(...lines.map((line) => line.length - line.trimStart().length)), name).toBe(0);
        }
    });

    it('line up their trailing comments', () => {
        for (const [name, story] of Object.entries(yaml)) {
            const columns = String(story.args?.code)
                .split('\n')
                .map((line) => line.search(/\s#\s/))
                .filter((column) => column >= 0);

            expect(new Set(columns).size, `${name}: ${columns}`).toBe(1);
        }
    });

    it("draw the ShellTabs output in columns of spaces, as gh draws them in a terminal", () => {
        for (const tab of stories.ShellTabs.args?.tabs ?? []) {
            const rows = tab.code.split('\n').slice(1, 3);

            expect(rows.join('\n'), tab.label ?? '').not.toContain('\t');

            for (const word of ['pass', 'https']) {
                expect(new Set(rows.map((row) => row.indexOf(word))).size, `${tab.label ?? ''}: ${word}`).toBe(1);
            }
        }
    });
});
