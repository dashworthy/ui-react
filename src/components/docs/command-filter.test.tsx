import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { below, colourOf, focusRingFaults } from '../../lib/docs/contrast';
import { serverThenHydrate } from '../../lib/docs/server-render';
import { CommandFilter } from './command-filter';
import type { CommandFilterGroup } from './command-filter';
import { DocsRouterProvider } from './docs-router';
import type { DocsLinkProps } from './docs-router';

const row = (command: string, args: string, about: string, options: string[] = []) => ({
    program: 'loom',
    command,
    args,
    href: `#${command}`,
    about,
    options,
});

const groups: CommandFilterGroup[] = [
    {
        name: 'Check',
        rows: [
            row('flows', '[--json]', 'List the flows', ['--json']),
            row('validate', '[-f <flow>]', 'Check a flow', ['-f, --file <flow>']),
        ],
    },
    {
        name: 'Run',
        rows: [
            row('advance', '<run> --reason <text> …', 'Move a run on', ['--reason <text>', '--record <name>=<value>']),
            row('next', '<run> [--json]', 'Carry a run on', ['--json']),
        ],
    },
    {
        name: 'See',
        rows: [row('export', '<run>', "Print a run's history as JSON")],
    },
];

const commands = () =>
    screen.queryAllByRole('listitem').map((item) => item.querySelector('a')?.getAttribute('href')?.slice(1) ?? '');

const field = () => screen.getByRole('searchbox', { name: 'Filter commands or options' });

/** Types into the field as React sees it. */
const type = (text: string) => fireEvent.change(field(), { target: { value: text } });

describe('CommandFilter', () => {
    it('renders every command on the server, with the controls off until the page loads', () => {
        const html = renderToString(<CommandFilter groups={groups} />);

        expect(html.match(/<li/g)).toHaveLength(5);
        expect(html).toContain('disabled=""');
    });

    describe('in the page', () => {
        beforeEach(() => {
            render(<CommandFilter groups={groups} />);
        });

        it('labels the field, and shows every command at first', () => {
            expect(field()).toBeEnabled();
            expect(commands()).toEqual(['flows', 'validate', 'advance', 'next', 'export']);
            expect(screen.getByRole('status')).toHaveTextContent('5 commands');
        });

        it('leaves only advance when you type record, which only its options hold', () => {
            type('record');

            expect(commands()).toEqual(['advance']);
            expect(screen.getByRole('status')).toHaveTextContent('1 of 5 commands');
            expect(screen.getByRole('list')).toHaveTextContent('--record <name>=<value>');
        });

        it('ignores a leading -- and case', () => {
            type('--RECORD');

            expect(commands()).toEqual(['advance']);
        });

        it('filters by a group, as a pressed toggle, and back', async () => {
            const run = screen.getByRole('button', { name: 'Run' });

            expect(run).toHaveAttribute('aria-pressed', 'false');

            await userEvent.click(run);

            expect(run).toHaveAttribute('aria-pressed', 'true');
            expect(commands()).toEqual(['advance', 'next']);

            await userEvent.click(run);

            expect(commands()).toHaveLength(5);
        });

        it('says when no command matches, and clears the filter', async () => {
            type('nothing like this');

            expect(commands()).toEqual([]);
            expect(screen.getByRole('status')).toHaveTextContent('No command matches');

            await userEvent.click(screen.getByRole('button', { name: 'Clear filter' }));

            expect(field()).toHaveValue('');
            expect(field()).toHaveFocus();
            expect(commands()).toHaveLength(5);
        });

        it('moves from the field down the list with the arrow keys, and back up', async () => {
            await userEvent.click(field());
            await userEvent.keyboard('{ArrowDown}');

            expect(screen.getByRole('link', { name: /loom flows/ })).toHaveFocus();

            await userEvent.keyboard('{ArrowDown}');

            expect(screen.getByRole('link', { name: /loom validate/ })).toHaveFocus();

            await userEvent.keyboard('{ArrowUp}{ArrowUp}');

            expect(field()).toHaveFocus();
        });

        it('clears the filter on Escape', async () => {
            await userEvent.type(field(), 'json');
            await userEvent.keyboard('{Escape}');

            expect(field()).toHaveValue('');
        });
    });

    it('links a command on another page through the host, and one on this page as an anchor', () => {
        const Link = ({ href, children, ...props }: DocsLinkProps) => (
            <a {...props} href={href} data-router="host">
                {children}
            </a>
        );

        render(
            <DocsRouterProvider Link={Link}>
                <CommandFilter
                    groups={[
                        {
                            name: 'Run',
                            rows: [
                                row('next', '<run>', 'Carry a run on'),
                                { ...row('start', '', 'Start a run'), href: '/docs/loom/0.x/runs#start-a-run' },
                            ],
                        },
                    ]}
                />
            </DocsRouterProvider>,
        );

        expect(screen.getByRole('link', { name: /loom next/ })).not.toHaveAttribute('data-router');
        expect(screen.getByRole('link', { name: /loom start/ })).toHaveAttribute('data-router', 'host');
    });

    it('follows the first command on Enter', async () => {
        const navigate = vi.fn((event: Event) => event.preventDefault());

        render(<CommandFilter groups={groups} />);
        screen.getByRole('link', { name: /loom advance/ }).addEventListener('click', navigate);

        await userEvent.type(field(), 'record{Enter}');

        expect(navigate).toHaveBeenCalledTimes(1);
    });

    it('leaves Enter to an input method that is composing a word, and follows nothing with no filter', () => {
        const navigate = vi.fn((event: Event) => event.preventDefault());

        render(<CommandFilter groups={groups} />);

        for (const link of screen.getAllByRole('link')) {
            link.addEventListener('click', navigate);
        }

        fireEvent.keyDown(field(), { key: 'Enter' });
        type('record');
        // Chrome and Firefox say isComposing; Safari sends the Enter that ends a word as key code 229.
        fireEvent.keyDown(field(), { key: 'Enter', isComposing: true });
        fireEvent.keyDown(field(), { key: 'Enter', keyCode: 229 });

        expect(navigate).not.toHaveBeenCalled();

        fireEvent.keyDown(field(), { key: 'Enter' });

        expect(navigate).toHaveBeenCalledTimes(1);
    });

    it('follows the first command of a group on Enter, with no words', async () => {
        const navigate = vi.fn((event: Event) => event.preventDefault());

        render(<CommandFilter groups={groups} />);
        screen.getByRole('link', { name: /loom advance/ }).addEventListener('click', navigate);

        await userEvent.click(screen.getByRole('button', { name: 'Run' }));
        fireEvent.keyDown(field(), { key: 'Enter' });

        expect(navigate).toHaveBeenCalledTimes(1);
    });

    it('keeps two programs, or two groups, with the same command apart', () => {
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

        try {
            render(
                <CommandFilter
                    groups={[
                        {
                            name: 'Run',
                            rows: [
                                row('start', '', 'Start a run'),
                                { ...row('start', '', 'Start the daemon'), program: 'loomd', href: '#loomd-start' },
                            ],
                        },
                        { name: 'Again', rows: [{ ...row('start', '', 'Start a run again'), href: '#start-again' }] },
                    ]}
                />,
            );

            type('daemon');

            expect(commands()).toEqual(['loomd-start']);

            type('start');

            expect(commands()).toEqual(['start', 'loomd-start', 'start-again']);
            expect(errors).not.toHaveBeenCalled();
        } finally {
            errors.mockRestore();
        }
    });

    it('keeps the list its field controls in the page when nothing matches', () => {
        render(<CommandFilter groups={groups} />);
        type('nothing like this');

        const list = document.getElementById(field().getAttribute('aria-controls')!);

        expect(list).not.toBeNull();
        expect(list).toBeEmptyDOMElement();
    });

    /** The list with the Run group pressed and `record` typed, and its parts. */
    async function drawn() {
        render(<CommandFilter groups={groups} />);

        const run = screen.getByRole('button', { name: 'Run' });

        await userEvent.click(run);
        type('record');

        return { run, link: screen.getByRole('link', { name: /loom advance/ }) };
    }

    it('keeps its text at 4.5:1, its placeholder and group names too', async () => {
        const { run, link } = await drawn();
        const accent: [string, string][] = [['the accent', colourOf(run.className, 'bg')]];

        expect(
            below(4.5, [
                ['placeholder', colourOf(field().className, 'placeholder:text')],
                ['typed filter', colourOf(field().className, 'text')],
                ['group toggle', colourOf(screen.getByRole('button', { name: 'Check' }).className, 'text')],
                ['pressed group toggle', colourOf(run.className, 'text'), accent],
                ['program', colourOf(within(link).getByText('loom').className, 'text')],
                ['command', colourOf(within(link).getByText('advance').className, 'text')],
                ['arguments', colourOf(within(link).getByText(/<run>/).parentElement!.className, 'text')],
                ['about', colourOf(within(link).getByText(/Move a run on/).className, 'text')],
                ['group', colourOf(within(link).getByText('· Run').className, 'text')],
                ['matched option', colourOf(within(link).getByText('--record <name>=<value>').className, 'text')],
            ]),
        ).toEqual([]);
    });

    it('keeps its field edge, pressed toggle and focus ring at 3:1', async () => {
        const { run } = await drawn();

        expect(
            below(3, [
                ['field edge', colourOf(field().className, 'border')],
                ['pressed group toggle', colourOf(run.className, 'bg')],
            ]),
        ).toEqual([]);
        expect(below(3, [['focus ring', colourOf(field().className, 'focus-visible:outline')]])).toEqual([]);
    });

    it('draws the docs focus ring on its field, its toggles, its commands and its clear button', () => {
        const { container } = render(<CommandFilter groups={groups} />);

        expect(focusRingFaults(container)).toEqual([]);

        type('nothing like this');

        expect(focusRingFaults(container)).toEqual([]);
    });

    it('hydrates the HTML the server drew, with no mismatch', async () => {
        const { errors, recovered, container } = await serverThenHydrate(<CommandFilter groups={groups} />);

        expect(errors).toEqual([]);
        expect(recovered).toEqual([]);
        expect(container.querySelectorAll('li')).toHaveLength(5);
        expect(within(container).getByRole('searchbox')).toBeEnabled();
        container.remove();
    });
});
