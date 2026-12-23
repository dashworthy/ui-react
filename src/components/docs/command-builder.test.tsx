import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resetStored } from '../../lib/docs/stored';
import { describeOption } from './command-builder';
import { CommandCard, COMMAND_MODE_KEY } from './command-card';
import type { CommandCardOption } from './command-card';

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

const field = (label: string) =>
    host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;

describe('CommandCard', () => {
    it('renders the usage on the server, with the toggle on Usage', () => {
        const html = renderToString(card());

        expect(html).toContain('Build it');
        expect(html).toContain('aria-pressed="true"');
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

        expect(output()).toBe('loom start --title "Add a --version flag"');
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

        expect(field('--input-file').disabled).toBe(true);
        expect(host.textContent).toContain('Not with --input');

        type(field('--input'), '');

        expect(field('--input-file').disabled).toBe(false);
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
        expect(field('--runs').disabled).toBe(true);
        expect(host.textContent).toContain('Needed by --details');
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
