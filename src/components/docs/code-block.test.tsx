import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetStored } from '../../lib/docs/stored';
import { TAB_CHOICE_KEY } from '../../lib/docs/tab-choice';
import { CodeBlock } from './code-block';
import type { CodeTab } from './code-block';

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
