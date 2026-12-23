import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { decoration, textPairs } from '../../lib/docs/text-colours';
import { below } from '../../test-contrast';
import { lastObserver, stubIntersectionObserver, stubReducedMotion } from '../../lib/docs/fake-intersection-observer';
import { serverThenHydrate } from '../../lib/docs/server-render';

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
import * as stories from './shell-code.stories';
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

describe('shellCopyText, for text written on Windows', () => {
    it('copies a command that goes on after a backslash, whatever ends its lines', () => {
        const crlf = '$ loom start review \\\r\n    --title "Fix"\r\nStarted r-12';
        const cr = '$ loom start review \\\r    --title "Fix"\rStarted r-12';

        expect(shellCopyText(crlf)).toBe('loom start review \\\n    --title "Fix"');
        expect(shellCopyText(cr)).toBe('loom start review \\\n    --title "Fix"');
    });

    it('draws a CRLF block as the same lines as an LF one', () => {
        const { container: crlf } = render(<ShellCode code={'$ loom status r-12\r\nr-12 waiting at plan'} />);
        const { container: lf } = render(<ShellCode code={'$ loom status r-12\nr-12 waiting at plan'} />);

        expect(crlf.innerHTML).toBe(lf.innerHTML);
    });
});

describe('shellCopyText, for a command over several lines', () => {
    it('goes on after a line that ends in a pipe, && or ||', () => {
        expect(shellCopyText('$ cat access.log |\n    grep 500\nfound 3')).toBe('cat access.log |\n    grep 500');
        expect(shellCopyText('$ npm ci &&\n    npm test\nok')).toBe('npm ci &&\n    npm test');
        expect(shellCopyText('$ loom validate ||\n    echo broken\nno problems')).toBe('loom validate ||\n    echo broken');
    });

    it('does not go on after a pipe in a comment or a string', () => {
        expect(shellCopyText('$ ls # a |\nnotes.md')).toBe('ls # a |');
        expect(shellCopyText('$ echo "a |"\na |')).toBe('echo "a |"');
    });

    it('copies a heredoc whole, to its end word, and reads the lines after as output', () => {
        expect(shellCopyText("$ cat <<'EOF' > notes.md\nhello |\nEOF\nwrote notes.md\n$ ls\nnotes.md")).toBe(
            "cat <<'EOF' > notes.md\nhello |\nEOF\nls",
        );
        expect(shellCopyText('$ cat <<-END\n\tone\n\tEND\ndone')).toBe('cat <<-END\n\tone\n\tEND');
        expect(shellCopyText('$ cat << "EOF"\n$ not a prompt\nEOF')).toBe('cat << "EOF"\n$ not a prompt\nEOF');
    });

    it('reads <<< as a string to read, not a heredoc', () => {
        expect(shellCopyText('$ cat <<< "hi"\nhi')).toBe('cat <<< "hi"');
    });
});

describe('commandTokens, on long hostile lines', () => {
    /** How long a call takes, in ms. */
    const timed = (run: () => unknown) => {
        const begun = performance.now();
        run();

        return performance.now() - begun;
    };

    it('reads 60,000 brackets of a usage line in linear time', () => {
        const line = `loom advance <run> ${']'.repeat(60_000)}x`;
        let tokens: ReturnType<typeof commandTokens> = [];

        expect(timed(() => (tokens = commandTokens(line, loom)))).toBeLessThan(1000);
        expect(tokens.map((token) => token.text).join('')).toBe(line);
    });

    it('reads 30,000 `;#` before a line separator in linear time', () => {
        const line = `${';#'.repeat(30_000)}\u2028`;
        let tokens: ReturnType<typeof commandTokens> = [];

        expect(timed(() => (tokens = commandTokens(line, loom)))).toBeLessThan(1000);
        expect(tokens.map((token) => token.text).join('')).toBe(line);
    });

    it('keeps the brackets and repeat marks of a usage word apart, as before', () => {
        const parts = (line: string) => commandTokens(line, loom).map((token) => `${token.text}:${token.colour}`);

        expect(parts('loom x <run> [[--a]]...')).toEqual([
            'loom:name',
            ' :null',
            'x:plain',
            ' :null',
            '<run>:plain',
            ' :null',
            '[[:plain',
            '--a:flag',
            ']]...:plain',
        ]);
        expect(parts('loom x <run> ....')).toContain('.:plain');
        expect(parts('loom x <run> ....')).toContain('...:plain');
    });

    it('reads a word named like an Object method as a word, not a group', () => {
        expect(() => commandTokens('loom constructor toString --json', loom)).not.toThrow();
        expect(paint('loom constructor toString')).toEqual(['loom:name', 'constructor:plain', 'toString:plain']);
    });
});

describe('ShellCode as its code changes', () => {
    it('shows every line of new code where it cannot animate', () => {
        const { container, rerender } = render(<ShellCode code="$ loom status" animate />);

        rerender(<ShellCode code={'$ loom status\n$ loom next r-12\nr-12 waits at plan'} animate />);

        expect(container.querySelectorAll('code > span')).toHaveLength(3);
        expect(container.querySelectorAll('code > span.invisible')).toHaveLength(0);
    });
});

describe('ShellCode while it waits to play', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('keeps its lines in the accessibility tree and find-in-page: see-through, not hidden', () => {
        stubIntersectionObserver();
        stubReducedMotion(false);
        const { container } = render(
            <ShellCode code={'$ loom start review --title "Fix it" --after r-11\nStarted r-12\n$ loom status r-12\nr-12 waits at plan'} animate />,
        );

        // Out of view at the observer's first report: it waits to play.
        lastObserver().report({ ratio: 0 });

        const lines = [...container.querySelectorAll('code > span')];
        // Hidden from sight and from screen readers is visibility: hidden, outside a layer already hidden from them.
        const hidden = [...container.querySelectorAll('.invisible')].filter(
            (element) => element.closest('[aria-hidden="true"]') === null,
        );

        expect(lines).toHaveLength(4);
        expect(hidden).toEqual([]);
        expect(lines.slice(1).every((line) => line.classList.contains('opacity-0'))).toBe(true);
        expect(container.querySelector('code')).toHaveTextContent('Started r-12');
        expect(container.querySelector('code')).toHaveTextContent('--after r-11');
    });
});

describe('the shell components for screen readers and the article', () => {
    it('hide the $ prompt from screen readers', () => {
        const { container } = render(
            <>
                <ShellCode code="$ loom status" />
                <ShellCommandLine text="loom next" />
            </>,
        );
        const prompts = [...container.querySelectorAll('span')].filter((span) => span.textContent === '$ ');

        expect(prompts).toHaveLength(2);

        for (const prompt of prompts) {
            expect(prompt.closest('[aria-hidden="true"]')).not.toBeNull();
        }
    });

    it('keep an inline command out of the article styles, with no ! classes', () => {
        const { container } = render(<ShellInline code="loom flows" />);
        const code = container.querySelector('code') as HTMLElement;

        expect(code).toHaveClass('not-prose', 'bg-docs-terminal', 'text-slate-200');
        expect(code.className.split(/\s+/).filter((name) => name.startsWith('!') || name.endsWith('!'))).toEqual([]);
    });

    it('name no local console, so the global one stays in reach', () => {
        const source = readFileSync(resolve(__dirname, 'shell-code.tsx'), 'utf8');

        expect(source).not.toMatch(/\b(?:const|let|var)\s+console\b/);
    });
});

describe('the shell colours', () => {
    it('keep every text colour at 4.5:1 on the terminal', () => {
        const { container } = render(
            <ShellCliProvider cli={loom}>
                <ShellCode
                    code={[
                        '$ loom start review --title "Fix it" --record result=pass # then wait',
                        'Started r-12 at plan, key=value, passed',
                        '$ for x in a; do echo $x | jq .; done',
                    ].join('\n')}
                />
                <ShellInline code="loom gate approve r-12 # ok" />
                <ShellCommandLine text="loom next r-12 --json" />
            </ShellCliProvider>,
        );

        // A line's prefix is decoration, hidden from screen readers; terminal.tsx's own test checks its colour.
        const pairs = textPairs(container, ['docs-terminal'], { skip: decoration });

        expect(pairs.length).toBeGreaterThan(5);
        expect(below(4.5, pairs)).toEqual([]);
    });
});

describe('the shell components on the server', () => {
    it('render on the server and hydrate without a mismatch', async () => {
        const { container, errors, recovered, root } = await serverThenHydrate(
            <ShellCliProvider cli={loom}>
                <ShellCode code={'$ loom status r-12\r\nr-12 waiting at plan'} animate />
                <ShellInline code="loom flows" />
                <ShellCommandLine text="loom validate" />
            </ShellCliProvider>,
        );

        expect(errors).toEqual([]);
        expect(recovered).toEqual([]);
        expect(container).toHaveTextContent('loom status r-12');
        act(() => root.unmount());
        container.remove();
    });
});

describe('the shell stories', () => {
    it('line up the trailing comments of a script, as drawn', () => {
        const { container } = render(<ShellCode code={String(stories.Script.args?.code)} />);
        const columns = [...container.querySelectorAll('code > span')]
            .map((line) => line.textContent ?? '')
            .filter((line) => line.includes('#'))
            .map((line) => line.indexOf('#'));

        expect(columns.length).toBeGreaterThan(1);
        expect(new Set(columns).size, String(columns)).toBe(1);
    });
});
