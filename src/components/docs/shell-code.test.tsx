import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
    chunks,
    commandTokens,
    isShell,
    ShellCliProvider,
    ShellCode,
    ShellCommandLine,
    shellCopyText,
    ShellInline,
} from './shell-code';
import type { ShellCli } from './shell-code';
import { TERMINAL_TOKEN_CLASSES } from './terminal';

const loom: ShellCli = {
    name: 'loom',
    subcommands: ['help', 'validate', 'flows', 'start', 'next', 'advance', 'status', 'end', 'init', 'update'],
    groups: { gate: ['approve', 'reject'], batch: ['start'] },
    pairFlags: ['--record', '--rename'],
};

/** Each token that is not space, as `text:colour`. */
const paint = (line: string, cli: ShellCli | null = loom) =>
    commandTokens(line, cli)
        .filter((token) => token.colour !== null)
        .map((token) => `${token.text}:${token.colour}`);

describe('commandTokens', () => {
    it('knows each command of the CLI, flows too', () => {
        expect(paint('loom flows --json')).toEqual([
            'loom:name',
            'flows:subcommand',
            '--json:flag',
        ]);
    });

    it('reads | in a command as a pipe, so the word after it is a command', () => {
        expect(paint('loom next r-0001 --json | jq -r .routes')).toEqual([
            'loom:name',
            'next:subcommand',
            'r-0001:run',
            '--json:flag',
            '|:plain',
            'jq:name',
            '-r:flag',
            '.routes:plain',
        ]);
    });

    it('reads | in a usage as "or", and keeps both choices of approve|reject', () => {
        expect(
            paint(
                'loom gate approve|reject <run> [--extra <n> | --to <stage>]',
            ),
        ).toEqual([
            'loom:name',
            'gate:subcommand',
            'approve:subcommand',
            '|:plain',
            'reject:subcommand',
            '<run>:plain',
            '[:plain',
            '--extra:flag',
            '<n>:plain',
            '|:plain',
            '--to:flag',
            '<stage>:plain',
            ']:plain',
        ]);
    });

    it('colours a flag inside brackets, with the brackets and repeat mark apart', () => {
        expect(
            paint(
                'loom advance <run> [--to <stage>] [--record <name>=<value>]...',
            ),
        ).toEqual([
            'loom:name',
            'advance:subcommand',
            '<run>:plain',
            '[:plain',
            '--to:flag',
            '<stage>:plain',
            ']:plain',
            '[:plain',
            '--record:flag',
            '<name>:key',
            '=:plain',
            '<value>:value',
            ']...:plain',
        ]);
    });

    it('colours no subcommand without a CLI, and reads a pair flag as any other', () => {
        expect(paint('loom flows --record title=Login', null)).toEqual([
            'loom:name',
            'flows:plain',
            '--record:flag',
            'title=Login:plain',
        ]);
    });

    it('colours only the subcommands the CLI names', () => {
        expect(paint('loom deploy --json')).toEqual([
            'loom:name',
            'deploy:plain',
            '--json:flag',
        ]);
        expect(paint('git status', loom)).toEqual(['git:name', 'status:plain']);
    });
});

describe('chunks', () => {
    it('keeps a bracket with the flag after it, and a flag with its value', () => {
        const text = (line: string) =>
            chunks(commandTokens(line, loom)).map((chunk) =>
                chunk
                    .map((token) => token.text)
                    .join('')
                    .trim(),
            );

        expect(
            text(
                'loom start --title <title> [--after <run>]... [--worktree [<branch>]]',
            ),
        ).toEqual([
            'loom start',
            '--title <title>',
            '[--after <run>]...',
            '[--worktree [<branch>]]',
        ]);
    });
});

describe('isShell and shellCopyText', () => {
    it('reads a shell language, or text with a $ line, as shell', () => {
        expect(isShell('bash', 'loom status')).toBe(true);
        expect(isShell('text', '$ loom status\nr-12 waiting')).toBe(true);
        expect(isShell('text', 'loom status')).toBe(false);
        expect(isShell('yaml', '$ loom status')).toBe(false);
    });

    it('copies the commands without their prompts or output', () => {
        expect(
            shellCopyText(
                '$ loom start review \\\n    --title "Fix it"\nStarted r-12\n$ loom status r-12\nr-12 waiting at plan',
            ),
        ).toBe('loom start review \\\n    --title "Fix it"\nloom status r-12');
    });
});

describe('the shell components', () => {
    const subcommand = (element: HTMLElement, text: string) =>
        [...element.querySelectorAll('span')].find(
            (span) => span.textContent === text && span.children.length === 0,
        )?.className;

    it("colour the provider's CLI's subcommands", () => {
        const { container } = render(
            <ShellCliProvider cli={loom}>
                <ShellCode code="$ loom status r-12" />
                <ShellInline code="loom flows" />
                <ShellCommandLine text="loom validate" />
            </ShellCliProvider>,
        );

        for (const word of ['status', 'flows', 'validate']) {
            expect(subcommand(container, word)).toBe(
                TERMINAL_TOKEN_CLASSES.subcommand,
            );
        }
    });

    it('take a CLI of their own over the provider’s, and none without either', () => {
        const { container } = render(
            <>
                <ShellCliProvider cli={loom}>
                    <ShellInline code="loom flows" cli={null} />
                </ShellCliProvider>
                <ShellInline code="loom status" />
                <ShellInline code="loom next" cli={loom} />
            </>,
        );

        expect(subcommand(container, 'flows')).toBe(TERMINAL_TOKEN_CLASSES.plain);
        expect(subcommand(container, 'status')).toBe(TERMINAL_TOKEN_CLASSES.plain);
        expect(subcommand(container, 'next')).toBe(TERMINAL_TOKEN_CLASSES.subcommand);
    });

    it('show output lines apart from commands, with the prompt', () => {
        render(<ShellCode code={'$ loom status r-12\nr-12 waiting at plan'} />);

        expect(screen.getByText('$')).toHaveClass('select-none');
        expect(screen.getByText('⎿', { exact: false })).toBeInTheDocument();
    });
});
