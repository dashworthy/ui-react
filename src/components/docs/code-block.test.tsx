import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { compile, optimize } from '@tailwindcss/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { textPairs, themeTokenClasses } from '../../lib/docs/text-colours';
import { serverThenHydrate } from '../../lib/docs/server-render';
import { resetStored } from '../../lib/docs/stored';
import { TAB_CHOICE_KEY } from '../../lib/docs/tab-choice';
import { below, docsColor, focusRingFaults } from '../../test-contrast';
import { inShadow } from '../../test-shadow';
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

/** A tab panel's focus: a solid 2px outline inside its edge, as #4's TerminalWindow story draws its panel's. */
const PANEL_FOCUS = [
    'outline-none',
    'focus-visible:outline-solid',
    'focus-visible:[outline-width:2px]',
    'focus-visible:-outline-offset-2',
    'focus-visible:outline-sky-400',
];

/**
 * The declarations of the `:focus-visible` rules Tailwind builds for a class
 * list that read a `--tw-*` variable with no fallback. Only Tailwind's
 * @property rules give those variables a value, and a stylesheet in a shadow
 * root does not register them, so there such a declaration draws nothing.
 */
async function focusTailwindReads(classes: string[]): Promise<string[]> {
    const compiler = await compile("@import 'tailwindcss';\n@import './theme.css';\n", {
        base: resolve(__dirname, '../..'),
        onDependency: () => {},
    });
    const css = optimize(compiler.build(classes)).code;

    return [...css.matchAll(/[^{}]*:focus-visible[^{}]*\{([^}]*)\}/g)].flatMap((rule) =>
        rule[1]
            .split(';')
            .map((declaration) => declaration.trim())
            .filter((declaration) => /var\(\s*--tw-[\w-]+\s*\)/.test(declaration)),
    );
}

describe('CodeBlock focus', () => {
    it('draws a tab panel\'s focus inside its edge, as the block clips what draws outside the panel', () => {
        render(
            <>
                <CodeBlock tabs={listener} />
                <CodeBlock tabs={shellTabs} />
            </>,
        );
        const panels = screen.getAllByRole('tabpanel');

        expect(panels).toHaveLength(2);

        for (const panel of panels) {
            expect(panel).toHaveAttribute('tabindex', '0');
            expect(panel).toHaveClass(...PANEL_FOCUS);
        }
    });

    it('draws every tab and button in the docs focus style, FOCUS.ring, with nothing beside it that undoes it or fades it in', () => {
        const { container } = render(
            <>
                <CodeBlock tabs={listener} />
                <CodeBlock tabs={shellTabs} />
                <CodeBlock title="loom/flows/default.yaml" lang="yaml" code="name: change" />
                <CodeBlock lang="yaml" code="name: change" />
                <CodeBlock lang="sh" code="loom init" />
            </>,
        );

        expect(focusables(container).filter((element) => element.getAttribute('role') !== 'tabpanel').length).toBeGreaterThan(8);
        // A panel draws its own focus, inside its edge (above); the list hands its focus on to its shown tab.
        expect(focusRingFaults(container, '[role="tabpanel"], [role="tablist"]')).toEqual([]);
    });

    it('draws its focus from no Tailwind variable that only an @property rule sets, so it shows in a shadow root', async () => {
        const { container } = render(
            <>
                <CodeBlock tabs={listener} />
                <CodeBlock tabs={shellTabs} />
                <CodeBlock lang="yaml" code="name: change" />
            </>,
        );
        const classes = [...new Set(focusables(container).flatMap((element) => element.className.split(/\s+/)))];

        expect(await focusTailwindReads(classes)).toEqual([]);
    });
});

describe('CodeBlock in a terminal window', () => {
    it("draws an untabbed shell block's title in the bar's flow, between the dots and Copy, not across the whole bar", () => {
        render(<CodeBlock lang="sh" code="loom init" />);

        const window = screen.getByRole('group', { name: 'terminal' });
        const copy = within(window).getByRole('button', { name: 'Copy' });
        const title = within(window).getByText('terminal');

        expect(title).not.toHaveClass('absolute');
        // Hidden while its slot is under 2rem wide, as on a phone, rather than cut to a sliver.
        expect(title.parentElement).toHaveClass('flex-1');
        expect(title.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
});

/** The same mount point in the light DOM, as a control for a shadow root's. */
function inLight(): { shadow: Document; mount: HTMLElement } {
    const mount = document.createElement('div');

    document.body.append(mount);

    return { shadow: document, mount };
}

const three: CodeTab[] = [
    { label: 'TypeScript', lang: 'ts', code: 'const a = 1' },
    { label: 'JavaScript', lang: 'js', code: 'const b = 2' },
    { label: 'Python', lang: 'python', code: 'c = 3' },
];
const shellThree: CodeTab[] = [
    { label: 'npm', lang: 'sh', code: 'npm install loom' },
    { label: 'pnpm', lang: 'sh', code: 'pnpm add loom' },
    { label: 'yarn', lang: 'sh', code: 'yarn add loom' },
];

/** Radix moves focus a tick after a key, in a setTimeout. */
const tick = () => act(() => new Promise((done) => setTimeout(done, 20)));
const selectedIn = (root: Document | ShadowRoot) =>
    [...root.querySelectorAll('[role=tab]')].find((tab) => tab.getAttribute('aria-selected') === 'true')?.textContent;
const focusedIn = (root: Document | ShadowRoot) => root.activeElement?.textContent;

/*
 * In a shadow root, document.activeElement is the host and never changes, so
 * Radix's roving focus, which stops when it changes, would focus and show
 * every tab in turn and stop on the last.
 */
describe.each([
    ['in the light DOM', inLight],
    ['in a shadow root', inShadow],
])('CodeBlock tabs %s', (_where, mountOf) => {
    afterEach(() => document.body.replaceChildren());

    it.each([
        ['code', three, ['TypeScript', 'JavaScript', 'Python']],
        ['shell', shellThree, ['npm', 'pnpm', 'yarn']],
    ])('%s: Tab onto the list keeps the shown tab, gives it the focus and stores nothing', async (_kind, tabs, labels) => {
        const { shadow, mount } = mountOf();

        render(<CodeBlock tabs={tabs} />, { container: mount });

        const list = shadow.querySelector<HTMLElement>('[role=tablist]')!;

        // Tab lands on the list first, as Radix gives it tabindex 0.
        expect(list.tabIndex).toBe(0);
        act(() => list.focus());
        await tick();

        expect(selectedIn(shadow)).toBe(labels[0]);
        expect(focusedIn(shadow)).toBe(labels[0]);
        expect(window.localStorage.getItem(TAB_CHOICE_KEY)).toBeNull();
    });

    it.each([
        ['code', three, ['TypeScript', 'JavaScript', 'Python']],
        ['shell', shellThree, ['npm', 'pnpm', 'yarn']],
    ])('%s: ArrowRight moves the focus to the next tab and shows it', async (_kind, tabs, labels) => {
        const { shadow, mount } = mountOf();

        render(<CodeBlock tabs={tabs} />, { container: mount });

        const first = shadow.querySelector<HTMLElement>('[role=tab]')!;

        act(() => first.focus());
        fireEvent.keyDown(first, { key: 'ArrowRight' });
        await tick();

        expect(focusedIn(shadow)).toBe(labels[1]);
        expect(selectedIn(shadow)).toBe(labels[1]);
    });

    it('ArrowLeft from the first tab goes round to the last, and Home and End go to the first and the last', async () => {
        const { shadow, mount } = mountOf();

        render(<CodeBlock tabs={three} />, { container: mount });

        const first = shadow.querySelector<HTMLElement>('[role=tab]')!;
        const press = async (key: string) => {
            fireEvent.keyDown(shadow.activeElement!, { key });
            await tick();

            return [focusedIn(shadow), selectedIn(shadow)];
        };

        act(() => first.focus());

        expect(await press('ArrowLeft')).toEqual(['Python', 'Python']);
        expect(await press('Home')).toEqual(['TypeScript', 'TypeScript']);
        expect(await press('End')).toEqual(['Python', 'Python']);
    });

    it('PageDown and PageUp go to the last and the first tab, as Radix has them, focus and shown tab together', async () => {
        const { shadow, mount } = mountOf();

        render(<CodeBlock tabs={three} />, { container: mount });

        act(() => shadow.querySelector<HTMLElement>('[role=tab]')!.focus());
        fireEvent.keyDown(shadow.activeElement!, { key: 'PageDown' });
        await tick();

        expect([focusedIn(shadow), selectedIn(shadow)]).toEqual(['Python', 'Python']);

        fireEvent.keyDown(shadow.activeElement!, { key: 'PageUp' });
        await tick();

        expect([focusedIn(shadow), selectedIn(shadow)]).toEqual(['TypeScript', 'TypeScript']);
    });

    it.each([
        ['Alt+ArrowLeft, Back on Windows and Linux', { key: 'ArrowLeft', altKey: true }],
        ['Meta+ArrowLeft, Back in Chrome on macOS', { key: 'ArrowLeft', metaKey: true }],
        ['Shift+ArrowRight', { key: 'ArrowRight', shiftKey: true }],
        ['Ctrl+End', { key: 'End', ctrlKey: true }],
    ])('leaves %s to the browser: not prevented, and the tab and the stored choice stay', async (_name, init) => {
        const { shadow, mount } = mountOf();

        render(<CodeBlock tabs={three} />, { container: mount });

        const first = shadow.querySelector<HTMLElement>('[role=tab]')!;

        act(() => first.focus());

        const notCancelled = fireEvent.keyDown(first, init);

        await tick();

        expect(notCancelled).toBe(true);
        expect([focusedIn(shadow), selectedIn(shadow)]).toEqual(['TypeScript', 'TypeScript']);
        expect(window.localStorage.getItem(TAB_CHOICE_KEY)).toBeNull();
    });

    it('leaves a second block on its tab while the reader tabs through the first', async () => {
        const { shadow, mount } = mountOf();

        render(
            <>
                <CodeBlock tabs={three} />
                <CodeBlock tabs={three} />
            </>,
            { container: mount },
        );

        act(() => shadow.querySelector<HTMLElement>('[role=tablist]')!.focus());
        await tick();

        expect(
            [...shadow.querySelectorAll('[role=tablist]')].map(
                (list) => [...list.querySelectorAll('[role=tab]')].find((tab) => tab.getAttribute('aria-selected') === 'true')?.textContent,
            ),
        ).toEqual(['TypeScript', 'TypeScript']);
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
        const pairs = bars.flatMap((bar) => textPairs(bar, ['docs-terminal-bar']));

        expect(bars).toHaveLength(2);
        expect(pairs.length).toBeGreaterThan(4);
        expect(below(4.5, pairs)).toEqual([]);
    });

    it("draws a tab panel's focus at 3:1 on the terminal and its bar", () => {
        const outline = docsColor(PANEL_FOCUS.join(' '), 'focus-visible:outline');

        expect(outline).toBe('sky-400');
        expect(below(3, [['focus-visible:outline-sky-400', outline, ['docs-terminal', 'docs-terminal-bar']]])).toEqual([]);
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
