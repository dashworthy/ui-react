import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { below, LIGHT, textPairs, themeTokenClasses } from '../../lib/docs/colour-contrast';
import type { Pair } from '../../lib/docs/colour-contrast';
import { serverThenHydrate } from '../../lib/docs/server-render';
import { resetStored } from '../../lib/docs/stored';
import { FOCUS } from '../../lib/docs/tokens';
import { DESCRIPTION_CONTENT, describeOption } from './command-builder';
import { CommandCard, COMMAND_MODE_KEY } from './command-card';
import type { CommandCardOption } from './command-card';
import * as stories from './command-card.stories';

const USAGE =
    'loom start [-f <flow>] --title <title> [--input <text> | --input-file <file>] [--after <run>]... [--worktree [<branch>]]';

const options: CommandCardOption[] = [
    {
        syntax: '-f <flow>',
        description: (
            <>
                The flow: a name in <code>loom/flows/</code>, or a path.
            </>
        ),
    },
    { syntax: '--title <title>', description: "The run's title. Required." },
    { syntax: '--input <text>', description: "The run's input." },
    { syntax: '--input-file <file>', description: 'Reads the input from a file.' },
    {
        syntax: '--after <run>',
        description: 'A run to wait for. Give one for each run.',
    },
    {
        syntax: '--worktree [<branch>]',
        description: 'Gives the run its own git worktree.',
    },
];

const EXAMPLE = '$ loom start --title "Add a --version flag"\nr-0001';

/** Loom's check of a run id. */
const run = { test: /^r-\d+$/, want: 'a run id, such as r-0001' };

const card = (code = USAGE, example: string | null = null) => (
    <CommandCard
        usage={code}
        options={options}
        example={example}
        valueChecks={{ run }}
    />
);

declare global {
    var IS_REACT_ACT_ENVIRONMENT: boolean;
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.clear();
    resetStored();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});

afterEach(() => {
    act(() => root.unmount());
    host.remove();
});

const button = (name: string) =>
    [...host.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === name,
    );

const output = () =>
    host.querySelector('[role="group"][aria-label="The command"] pre')?.textContent;

/** The Copy button of the built command's terminal. */
const copy = () =>
    [
        ...host.querySelectorAll<HTMLButtonElement>(
            '[role="group"][aria-label="The command"] button',
        ),
    ].find((b) => b.textContent?.includes('Copy'));

/** Types into a field as React sees it. */
function type(input: HTMLInputElement, text: string) {
    act(() => {
        Reflect.set(HTMLInputElement.prototype, 'value', text, input);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

/** A field by its name; jsdom's selectors misread a name such as `<run> 2`. */
const field = (label: string) =>
    [...host.querySelectorAll('input')].find((input) => input.getAttribute('aria-label') === label)!;

/** The texts an element is described by, in order. */
const describedBy = (element: Element) =>
    (element.getAttribute('aria-describedby') ?? '')
        .split(/\s+/)
        .filter((id) => id !== '')
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ');

/** Made up: one command, two usage lines with different arguments. */
const STATUS = 'loom status <run> [--json]\nloom status --all [--json]';

describe('CommandCard', () => {
    it('renders the usage on the server, with the toggle on Usage', () => {
        const html = renderToString(card());
        const server = document.createElement('div');

        server.innerHTML = html;

        const tab = (name: string) =>
            [...server.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);

        expect(tab('Usage')).toHaveAttribute('aria-pressed', 'true');
        expect(tab('Build it')).toHaveAttribute('aria-pressed', 'false');
        expect(html).not.toContain('The command');
    });

    it('has no toggle when the usage is an example run', () => {
        act(() =>
            root.render(
                card('loom advance r-0001 --to implement --reason "fix"'),
            ),
        );

        expect(button('Build it')).toBeUndefined();
    });

    it('builds the command as you fill in the fields, and keeps the mode', () => {
        act(() => root.render(card()));
        act(() => button('Build it')!.click());

        expect(window.localStorage.getItem(COMMAND_MODE_KEY)).toBe('build');
        expect(output()).toBe('loom start --title <title>');
        expect(host.textContent).toContain('Give --title a value.');
        expect(copy()?.disabled).toBe(true);

        type(field('--title'), 'Add a --version flag');

        expect(output()).toBe("loom start --title 'Add a --version flag'");
        expect(host.textContent).not.toContain('Give --title a value.');
        expect(host.textContent).toContain('Ready to run.');
        expect(copy()?.disabled).toBe(false);
    });

    it('says a command with only options is ready as it is, and lists its boxes short', () => {
        act(() => root.render(card('loom status [--json]')));
        act(() => button('Build it')!.click());

        expect(output()).toBe('loom status');
        expect(host.textContent).toContain('Ready to run as it is.');
        expect(copy()?.disabled).toBe(false);
        expect(host.querySelector('[class*="grid-cols"]')).toBeNull();

        act(() => field('--json').click());

        expect(output()).toBe('loom status --json');
        expect(host.textContent).toContain('Ready to run.');
        expect(host.textContent).not.toContain('as it is');
    });

    it('has a field for every option from the start, with its description', () => {
        act(() => root.render(card()));
        act(() => button('Build it')!.click());

        expect(field('-f')).not.toBeNull();
        expect(field('--after')).not.toBeNull();
        expect(host.textContent).toContain('A run to wait for.');
        expect(host.textContent).not.toContain('Add an option');

        type(field('--after'), 'r-0001');

        expect(output()).toBe('loom start --title <title> --after r-0001');

        act(() => button('Another --after')!.click());
        type(field('--after 2'), 'r-0002');

        expect(output()).toBe(
            'loom start --title <title> --after r-0001 --after r-0002',
        );

        act(() =>
            host
                .querySelector<HTMLButtonElement>(
                    'button[aria-label="Remove --after 2"]',
                )!
                .click(),
        );
        type(field('--after'), '');

        expect(output()).toBe('loom start --title <title>');
    });

    it('ticks an option, and takes its optional value', () => {
        act(() => root.render(card()));
        act(() => button('Build it')!.click());
        act(() => field('--worktree').click());

        expect(field('--worktree').checked).toBe(true);
        expect(output()).toBe('loom start --title <title> --worktree');

        type(field('--worktree <branch>'), 'fix/login');

        expect(output()).toBe(
            'loom start --title <title> --worktree fix/login',
        );

        act(() => field('--worktree').click());

        expect(output()).toBe('loom start --title <title>');
        expect(field('--worktree <branch>').value).toBe('');
    });

    it('turns off a field that cannot go with one already filled in', () => {
        act(() => root.render(card()));
        act(() => button('Build it')!.click());
        type(field('--input'), 'Fix the login');

        expect(field('--input-file')).toHaveAttribute('aria-disabled', 'true');
        expect(host.textContent).toContain('Not with --input');

        type(field('--input'), '');

        expect(field('--input-file')).not.toHaveAttribute('aria-disabled');
        expect(host.textContent).not.toContain('Not with --input');
    });

    it('lets a choice be taken back when the command does not need it', () => {
        act(() =>
            root.render(
                card(
                    'loom advance <run> --reason <text> [--result <passed|failed>]',
                ),
            ),
        );
        act(() => button('Build it')!.click());

        const result = host.querySelector<HTMLSelectElement>(
            'select[aria-label="--result"]',
        )!;
        const choose = (value: string) =>
            act(() => {
                result.value = value;
                result.dispatchEvent(new Event('change', { bubbles: true }));
            });

        choose('failed');

        expect(output()).toBe(
            'loom advance <run> --reason <text> --result failed',
        );

        choose('');

        expect(output()).toBe('loom advance <run> --reason <text>');
    });

    it('ticks the option that another needs, and says which', () => {
        act(() =>
            root.render(
                card(
                    'loom example [--runs [--details]] [--out <file> | --watch]',
                ),
            ),
        );
        act(() => button('Build it')!.click());
        act(() => field('--details').click());

        expect(output()).toBe('loom example --runs --details');
        expect(field('--runs').checked).toBe(true);
        expect(field('--runs')).toHaveAttribute('aria-disabled', 'true');
        expect(describedBy(field('--runs'))).toContain('Needed by --details');

        act(() => field('--runs').click());

        expect(field('--runs').checked).toBe(true);
    });

    it('shows a run and the options under Usage, not the syntax line', () => {
        const html = renderToString(card(USAGE, EXAMPLE));

        expect(html).toContain('>Example<');
        expect(html).toContain('Add a --version flag');
        expect(html).not.toContain('[--worktree');
    });

    it('labels each option from the syntax: Required, and what it cannot go with', () => {
        act(() => root.render(card(USAGE, EXAMPLE)));

        const row = (syntax: string) =>
            [...host.querySelectorAll('dl > div')].find(
                (row) => row.querySelector('dt')?.textContent === syntax,
            )?.textContent ?? '';

        expect(row('--title <title>')).toContain('Required');
        expect(row('--input <text>')).toContain('Not with --input-file');
        expect(row('--input-file <file>')).toContain('Not with --input');
        expect(row('--after <run>')).not.toMatch(/Required|Not with/);
    });

    it("puts the built command in the run's place under Build it", () => {
        act(() => root.render(card(USAGE, EXAMPLE)));
        act(() => button('Build it')!.click());

        expect(host.textContent).not.toContain('Add a --version flag');
        expect(output()).toBe('loom start --title <title>');
    });

    it('shows a usage it cannot build as written, with its example', () => {
        const html = renderToString(
            card('loom next <run>\nloom status [--json]', EXAMPLE),
        );

        expect(html).toContain('--json');
        expect(html).toContain('Add a --version flag');
        expect(html).not.toContain('Build it');
    });
});

describe('describeOption', () => {
    it('finds an option by its flag, alone or beside another name', () => {
        expect(describeOption(options, '--worktree')).toBe(
            'Gives the run its own git worktree.',
        );
        expect(
            describeOption(
                [{ syntax: '-f, --file <flow>', description: 'x' }],
                '--file',
            ),
        ).toBe('x');
        expect(describeOption(options, '--nope')).toBeNull();
        expect(describeOption([{ description: 'As prose.' }], '--json')).toBeNull();
    });
});

describe('CommandCard with React content', () => {
    it('shows what the command does above the card, and a description with its markup', () => {
        act(() =>
            root.render(
                <CommandCard usage={USAGE} options={options}>
                    <p>
                        <code>loom start</code> checks a flow and starts a run on it.
                    </p>
                </CommandCard>,
            ),
        );

        expect(host.querySelector('p')).toHaveTextContent(
            'loom start checks a flow and starts a run on it.',
        );

        const flow = [...host.querySelectorAll('dl > div')].find(
            (row) => row.querySelector('dt')?.textContent === '-f <flow>',
        );

        expect(flow?.querySelector('dd code')).toHaveTextContent('loom/flows/');
    });

    it('lists the options as written when one is prose, not a syntax', () => {
        act(() =>
            root.render(
                <CommandCard
                    usage="loom status [--json]"
                    options={[
                        { syntax: '--json', description: 'Shows the same as JSON.' },
                        { description: 'A run that waited too long ends its line with stale.' },
                    ]}
                />,
            ),
        );

        const items = [...host.querySelectorAll('ul > li')].map((li) => li.textContent);

        expect(items).toEqual([
            '--json Shows the same as JSON.',
            'A run that waited too long ends its line with stale.',
        ]);
        expect(host.querySelector('dl')).toBeNull();
    });

    it("checks a value only with the host's check for its placeholder", () => {
        const after = (valueChecks?: { run: typeof run }) => {
            act(() =>
                root.render(
                    <CommandCard
                        usage="loom next <run> [--json]"
                        options={[]}
                        valueChecks={valueChecks}
                    />,
                ),
            );
            act(() => button('Build it')!.click());
            type(field('<run>'), '12');

            return host.textContent;
        };

        expect(after()).toContain('Ready to run.');
        expect(after({ run })).toContain('<run>: Give a run id, such as r-0001.');
    });
});

describe('CommandCard modes', () => {
    it('keeps the focus on the pressed tab when the mode changes', () => {
        act(() => root.render(card()));
        act(() => button('Build it')!.focus());
        act(() => button('Build it')!.click());

        expect(button('Build it')).toHaveAttribute('aria-pressed', 'true');
        expect(document.activeElement).toBe(button('Build it'));

        act(() => button('Usage')!.focus());
        act(() => button('Usage')!.click());

        expect(document.activeElement).toBe(button('Usage'));
    });

    it('starts an empty form when the usage changes', () => {
        act(() => root.render(card('loom next <run> [--json]')));
        act(() => button('Build it')!.click());
        act(() => field('--json').click());

        expect(output()).toBe('loom next <run> --json');

        act(() => root.render(card('loom status [--json] [--all]')));

        expect(output()).toBe('loom status');
    });
});

describe('CommandBuilder with several usage lines', () => {
    it('turns <run> off once --all is ticked, says why, and is ready to run', () => {
        act(() => root.render(card(STATUS)));
        act(() => button('Build it')!.click());
        act(() => field('--all').click());

        expect(output()).toBe('loom status --all');
        expect(copy()?.disabled).toBe(false);
        expect(field('<run>')).toHaveAttribute('aria-disabled', 'true');
        expect(describedBy(field('<run>'))).toContain('Not with --all');
    });

    it('turns --all off once a run is typed, so the run is never dropped', () => {
        act(() => root.render(card(STATUS)));
        act(() => button('Build it')!.click());
        type(field('<run>'), 'r-1');
        act(() => field('--all').click());

        expect(output()).toBe('loom status r-1');
        expect(field('--all').checked).toBe(false);
        expect(field('--all')).toHaveAttribute('aria-disabled', 'true');
        expect(describedBy(field('--all'))).toContain('Not with <run>');
    });
});

describe('CommandBuilder fields', () => {
    it('keeps a field that is off in the tab order, says why, and takes no change', () => {
        act(() => root.render(card()));
        act(() => button('Build it')!.click());
        type(field('--input'), 'Fix the login');

        const off = field('--input-file');

        expect(off.disabled).toBe(false);
        expect(off).toHaveAttribute('aria-disabled', 'true');
        expect(describedBy(off)).toContain('Not with --input');

        type(off, 'notes.md');

        expect(field('--input-file').value).toBe('');
        expect(output()).toBe("loom start --title <title> --input 'Fix the login'");
    });

    it("ties a value's problem to its field", () => {
        act(() => root.render(<CommandCard usage="loom next <run> [--json]" options={[]} valueChecks={{ run }} />));
        act(() => button('Build it')!.click());
        type(field('<run>'), '12');

        expect(field('<run>')).toHaveAttribute('aria-invalid', 'true');
        expect(describedBy(field('<run>'))).toContain('Give a run id, such as r-0001');
    });

    it('says a run cannot start with -, which the command would read as an option', () => {
        act(() => root.render(<CommandCard usage="loom next <run> [--json]" options={[]} />));
        act(() => button('Build it')!.click());
        type(field('<run>'), '--help');

        expect(host.textContent).toContain('<run>: Give a value that does not start with -.');
        expect(field('<run>')).toHaveAttribute('aria-invalid', 'true');
        expect(copy()?.disabled).toBe(true);
    });

    it('gives an argument that can repeat a field for each value', () => {
        act(() => root.render(card('loom wait <run>... [--json]')));
        act(() => button('Build it')!.click());
        type(field('<run>'), 'r-1');
        act(() => button('Another <run>')!.click());
        type(field('<run> 2'), 'r-2');

        expect(output()).toBe('loom wait r-1 r-2');
    });

    it('says in words that a value can be left out, not only in its placeholder', () => {
        act(() => root.render(card()));
        act(() => button('Build it')!.click());

        const branch = field('--worktree <branch>');

        expect(branch.placeholder).toBe('<branch>');
        expect(describedBy(branch)).toContain('optional');
    });
});

describe('CommandCard colours and focus', () => {
    /** The text on the light panel under the terminal, each on white and on the docs surface of a field that is off. */
    const panelPairs = (): Pair[] =>
        textPairs(host, ['white', 'docs-surface'], {
            skip: (element) => element.getAttribute('role') === 'group',
        });

    it('keeps the options list and the form at 4.5:1, placeholders too', () => {
        act(() => root.render(card(USAGE, EXAMPLE)));

        const list = panelPairs();

        act(() => button('Build it')!.click());
        type(field('--input'), 'Fix the login');

        const form = panelPairs();

        expect(list.length).toBeGreaterThan(10);
        expect(form.some((pair) => pair.name.includes('(placeholder)'))).toBe(true);
        expect(below(4.5, [...list, ...form])).toEqual([]);
    });

    it('draws every control in the docs focus style, FOCUS.ring, and no other outline or ring', () => {
        act(() => root.render(card()));
        act(() => button('Build it')!.click());
        act(() => button('Another --after')!.click());

        const controls = [...host.querySelectorAll<HTMLElement>('input, select, button')];
        const ring = FOCUS.ring.split(' ');

        expect(controls.length).toBeGreaterThan(10);

        for (const control of controls) {
            const classes = control.className.split(/\s+/);

            expect(classes, control.getAttribute('aria-label') ?? control.textContent ?? '').toEqual(expect.arrayContaining(ring));
            expect(
                classes.filter((name) => !ring.includes(name) && /^(?:ring|outline|shadow)/.test(name.split(':').at(-1) ?? '')),
                control.getAttribute('aria-label') ?? control.textContent ?? '',
            ).toEqual([]);
        }
    });

    it('rings a link in a description as FOCUS.ring rings a control, from no outline-2, which a shadow root cannot draw', () => {
        const classes = DESCRIPTION_CONTENT.split(/\s+/);
        const link = FOCUS.ring.split(' ').map((name) => name.replace(/^focus-visible:/, '[&_a:focus-visible]:'));

        expect(classes).toEqual(expect.arrayContaining(link));
        expect(
            classes.filter((name) => name.startsWith('[&_a:focus-visible]:') && !link.includes(name)),
        ).toEqual([]);
    });

    it('underlines the links in descriptions at all times', () => {
        const linked: CommandCardOption[] = [
            {
                syntax: '--json',
                description: (
                    <>
                        Shows the same as <a href="/docs/json">JSON</a>.
                    </>
                ),
            },
        ];
        /** Whether the link sits in an element that underlines its links, not only on hover. */
        const underlined = () => {
            for (let element = host.querySelector('a')?.parentElement; element; element = element.parentElement) {
                if ((element.getAttribute('class') ?? '').split(/\s+/).includes('[&_a]:underline')) {
                    return true;
                }
            }

            return false;
        };

        act(() => root.render(<CommandCard usage="loom status [--json]" options={linked} />));

        expect(underlined()).toBe(true);

        act(() => button('Build it')!.click());

        expect(underlined()).toBe(true);
    });

    it('draws in the docs colours, not the app theme', () => {
        act(() => root.render(card(USAGE, EXAMPLE)));

        const list = themeTokenClasses(host);

        act(() => button('Build it')!.click());

        expect([...list, ...themeTokenClasses(host)]).toEqual([]);
        expect(below(3, LIGHT.map((on) => ({ name: 'ring', colour: 'var(--docs-accent)', on })))).toEqual([]);
    });
});

describe('CommandCard examples and the server', () => {
    it('shows an example written on Windows with plain line ends', () => {
        act(() => root.render(card(USAGE, 'r-0001 waits at build\r\nr-0002 waits at plan')));

        expect(host.querySelector('pre')?.textContent).toBe('r-0001 waits at build\nr-0002 waits at plan');
    });

    it('renders on the server and hydrates without a mismatch, in either mode', async () => {
        const usage = await serverThenHydrate(card(USAGE, EXAMPLE));

        expect([...usage.errors, ...usage.recovered]).toEqual([]);
        act(() => usage.root.unmount());
        usage.container.remove();

        window.localStorage.setItem(COMMAND_MODE_KEY, 'build');
        resetStored();

        const build = await serverThenHydrate(card(USAGE, EXAMPLE));

        expect([...build.errors, ...build.recovered]).toEqual([]);
        expect(build.container).toHaveTextContent('loom start --title <title>');
        act(() => build.root.unmount());
        build.container.remove();
    });
});

describe('the command card stories', () => {
    it("indent each line under a heading of the FlagsOnly example, as loom next prints them", () => {
        const lines = String(stories.FlagsOnly.args?.example).split('\n').slice(2);
        // A heading ends in a colon; the lines under it are indented.
        const unindented = lines.filter((line, n) => n > 0 && !line.endsWith(':') && !line.startsWith('  '));

        expect(unindented).toEqual([]);
    });
});
