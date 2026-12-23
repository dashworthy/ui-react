import { act, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { textPairs } from '../../lib/docs/text-colours';
import { below, DOCS_BACKGROUNDS } from '../../test-contrast';
import { serverThenHydrate } from '../../lib/docs/server-render';
import { Compare } from './compare';
import * as stories from './compare.stories';

const handoff = {
    wrong: {
        title: 'Without --handoff',
        lang: 'text',
        code: '$ loom advance r-0001 --to build --reason "small fix"\nloom: give --handoff to leave the agent stage triage',
    },
    right: {
        title: 'With --handoff',
        lang: 'text',
        code: '$ loom advance r-0001 --to build --reason "small fix" --handoff "The redirect drops the page"\nr-0001 waits at build (visit 1)',
    },
};

describe('Compare', () => {
    it('shows the wrong way, then the right way, each under its title', () => {
        render(<Compare {...handoff} />);

        const [wrong, right] = screen.getAllByRole('figure');

        expect(wrong).toHaveTextContent('✕Wrong: Without --handoff');
        expect(right).toHaveTextContent('✓Right: With --handoff');
        const terminals = screen.getAllByRole('group', { name: 'terminal' });

        expect(terminals).toHaveLength(2);
        expect(terminals[0]).toHaveTextContent('loom: give --handoff');
        expect(terminals[1]).toHaveTextContent('r-0001 waits at build (visit 1)');
        expect(wrong).toContainElement(terminals[0]!);
        expect(right).toContainElement(terminals[1]!);
    });

    it('names a side Wrong or Right without a title, and takes React content as one', () => {
        render(
            <Compare
                wrong={{ lang: 'yaml', code: 'at: leave' }}
                right={{
                    title: (
                        <>
                            With <code>onReject</code>
                        </>
                    ),
                    lang: 'yaml',
                    code: 'at: leave\nonReject: plan',
                }}
            />,
        );

        const wrong = screen.getByRole('figure', { name: 'Wrong' });
        const right = screen.getByRole('figure', { name: 'Right: With onReject' });

        expect(wrong).toHaveTextContent('✕Wrong');
        expect(right.querySelector('figcaption code')).toHaveTextContent('onReject');
    });

    it('tells a screen reader which side is wrong and which is right, in words, not by colour and mark alone', () => {
        render(<Compare {...handoff} />);

        expect(screen.getByRole('figure', { name: 'Wrong: Without --handoff' })).toBeInTheDocument();
        expect(screen.getByRole('figure', { name: 'Right: With --handoff' })).toBeInTheDocument();

        for (const mark of screen.getAllByText(/^[✕✓]$/)) {
            expect(mark).toHaveAttribute('aria-hidden', 'true');
        }
    });

    it('shows the file a side is from over its code', () => {
        render(
            <Compare
                wrong={{ file: 'loom/flows/default.yaml', lang: 'yaml', code: 'at: leave' }}
                right={{ file: 'loom/flows/default.yaml', lang: 'yaml', code: 'at: leave\nonReject: plan' }}
            />,
        );

        const wrong = screen.getByRole('figure', { name: 'Wrong' });

        expect(within(wrong).getByText('[ loom/flows/default.yaml ]')).toBeInTheDocument();
    });

    it('keeps each title at 4.5:1 on the page, the surface and white', () => {
        render(<Compare {...handoff} />);

        // Each side's title line, found by its text, whatever element holds it.
        const captions = [/Without --handoff$/, /With --handoff$/].map((title) =>
            screen.getByText(
                (_, element) => element !== null && element.matches('p, figcaption') && title.test(element.textContent ?? ''),
            ),
        );
        const pairs = captions.flatMap((caption) => textPairs(caption, DOCS_BACKGROUNDS));

        // One for each title, each on the page, the surface and white.
        expect(pairs).toHaveLength(2);
        expect(below(4.5, pairs)).toEqual([]);
    });

    it('renders on the server and hydrates without a mismatch', async () => {
        const { errors, recovered, container, root } = await serverThenHydrate(<Compare {...handoff} />);

        expect(errors).toEqual([]);
        expect(recovered).toEqual([]);
        expect(container).toHaveTextContent('Wrong: Without --handoff');
        act(() => root.unmount());
        container.remove();
    });
});

describe('Compare titles and stories', () => {
    it('keeps a title of React content in one piece, so the row puts no gap inside it', () => {
        render(<Compare {...(stories.Yaml.args as Parameters<typeof Compare>[0])} />);

        for (const mark of ['✕', '✓']) {
            const row = screen.getByText(mark).parentElement!;

            // Text loose in the flex row would be an item of its own, with a gap before ", a rejection".
            expect([...row.childNodes].map((node) => node.nodeName)).toEqual(['SPAN', 'SPAN']);
        }
    });

    it('gives the Yaml story code that starts at the left edge, lines up its comments and fits a side without scrolling', () => {
        for (const side of ['wrong', 'right'] as const) {
            const lines = String(stories.Yaml.args?.[side]?.code).split('\n');
            const comments = lines.map((line) => line.search(/\s#\s/)).filter((column) => column >= 0);

            expect(Math.min(...lines.map((line) => line.length - line.trimStart().length)), side).toBe(0);
            expect(new Set(comments).size, `${side}: ${comments}`).toBeLessThanOrEqual(1);
            // A side of the docs column holds about 42 characters at 13px.
            expect(Math.max(...lines.map((line) => line.length)), side).toBeLessThanOrEqual(40);
        }
    });
});
