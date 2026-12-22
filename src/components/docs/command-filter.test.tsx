import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
});
