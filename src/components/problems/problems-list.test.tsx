import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Problem, ProblemTarget } from '../../lib/problems/types';
import { ProblemsList } from './problems-list';

const review: ProblemTarget = { id: 'stages.0', kind: 'Stage', label: 'review' };
const route: ProblemTarget = { id: 'stages.0.routes.0', kind: 'Route', label: 'review → ship' };
const name: ProblemTarget = { id: 'name', label: 'Name' };

const problems: Problem[] = [
    { id: 'a', severity: 'error', message: 'No stage is named ship.', target: route, field: 'To' },
    { id: 'b', severity: 'warning', message: 'The flow has no description.' },
    { id: 'c', severity: 'error', message: 'No route reaches review from start.', target: review, line: 14 },
    { id: 'd', severity: 'error', message: 'Uses {{plan.summary}}, which no earlier stage records.', target: review, field: 'Prompt' },
];

const user = () => userEvent.setup({ delay: null });

/*
 | jsdom computes no `display` for a span, so dom-accessibility-api puts a space at the edge of each
 | element in a name: between a field's isolated span and its colon, `To : …`, and between a label
 | and the colon after it, `Stage review : …`. A browser draws spans inline and adds none, so a name
 | is matched with that one space taken out.
 */
const named = (expected: string) => (name: string) => name.replace(/ :/g, ':') === expected;

describe('ProblemsList', () => {
    it('is a region named by its heading, which counts the problems and their kinds', () => {
        render(<ProblemsList problems={problems} />);

        expect(screen.getByRole('region', { name: '4 problems: 3 errors, 1 warning' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 2, name: '4 problems: 3 errors, 1 warning' })).toBeInTheDocument();
    });

    it('takes the heading level the host gives', () => {
        render(<ProblemsList problems={problems.slice(0, 1)} headingLevel={3} />);

        expect(screen.getByRole('heading', { level: 3, name: '1 error' })).toBeInTheDocument();
    });

    it('heads warnings alone as warnings, and errors alone as errors, as warnings do not stop a save', () => {
        const { rerender } = render(<ProblemsList problems={[problems[1], { ...problems[1], id: 'b2' }]} />);

        expect(screen.getByRole('heading', { name: '2 warnings' })).toBeInTheDocument();

        rerender(<ProblemsList problems={[problems[0], problems[2]]} />);

        expect(screen.getByRole('heading', { name: '2 errors' })).toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('2 errors');
    });

    it('lists the problems by the element each is about, in the order each first appears', () => {
        render(<ProblemsList problems={problems} wholeLabel="Whole flow" />);

        const groups = screen.getAllByRole('list', { name: /./ });

        expect(groups.map((group) => group.getAttribute('aria-label') ?? group.textContent)).toHaveLength(3);
        expect(screen.getByRole('list', { name: 'Route review → ship' })).toBeInTheDocument();
        expect(screen.getByRole('list', { name: 'Whole flow' })).toBeInTheDocument();

        const stage = screen.getByRole('list', { name: 'Stage review' });
        const items = within(stage).getAllByRole('listitem');

        expect(items.map((item) => item.textContent)).toEqual([
            'ErrorNo route reaches review from start.line 14',
            'ErrorPrompt: Uses {{plan.summary}}, which no earlier stage records.',
        ]);
    });

    it('names a group about the whole General unless the host names it', () => {
        render(<ProblemsList problems={[problems[1]]} />);

        expect(screen.getByRole('list', { name: 'General' })).toBeInTheDocument();
    });

    it('says each problem’s severity in words, not colour alone', () => {
        render(<ProblemsList problems={problems} />);

        expect(screen.getAllByText('Error')).toHaveLength(3);
        expect(screen.getAllByText('Warning')).toHaveLength(1);
    });

    it('makes each problem with an element a button that gives the host the element and the problem', async () => {
        const onSelect = vi.fn();
        render(<ProblemsList problems={problems} onSelect={onSelect} />);

        await user().click(screen.getByRole('button', { name: named('Error Route review → ship: To: No stage is named ship.') }));

        expect(onSelect).toHaveBeenCalledOnce();
        expect(onSelect).toHaveBeenCalledWith(route, problems[0]);
    });

    it('reaches and selects a problem from the keyboard', async () => {
        const onSelect = vi.fn();
        render(<ProblemsList problems={problems} onSelect={onSelect} collapsible={false} />);

        await user().tab();
        expect(screen.getByRole('button', { name: /Route review → ship/ })).toHaveFocus();

        await user().tab();
        await user().keyboard('{Enter}');

        expect(onSelect).toHaveBeenCalledOnce();
        expect(onSelect).toHaveBeenCalledWith(review, problems[2]);
    });

    it('leaves a problem about the whole as text, as there is nothing to select', () => {
        render(<ProblemsList problems={problems} onSelect={vi.fn()} collapsible={false} />);

        expect(screen.getAllByRole('button')).toHaveLength(3);
        expect(screen.queryByRole('button', { name: /no description/ })).not.toBeInTheDocument();
        expect(screen.getByText('The flow has no description.')).toBeInTheDocument();
    });

    it('lists problems as text, not buttons, when the host takes no selection', () => {
        render(<ProblemsList problems={problems} collapsible={false} />);

        expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });

    it('folds the list from its heading, keeping the count in view, and opens it again', async () => {
        render(<ProblemsList problems={problems} />);
        const toggle = screen.getByRole('button', { name: '4 problems: 3 errors, 1 warning' });

        expect(toggle).toHaveAttribute('aria-expanded', 'true');

        await user().click(toggle);

        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByRole('list')).not.toBeInTheDocument();
        expect(screen.getByRole('heading', { name: '4 problems: 3 errors, 1 warning' })).toBeInTheDocument();

        await user().click(toggle);

        expect(screen.getAllByRole('listitem')).not.toHaveLength(0);
    });

    it('starts folded when the host asks, and follows the host when it holds the state', async () => {
        const onOpenChange = vi.fn();
        const { rerender } = render(<ProblemsList problems={problems} defaultOpen={false} />);

        expect(screen.queryByRole('list')).not.toBeInTheDocument();

        rerender(<ProblemsList problems={problems} open={false} onOpenChange={onOpenChange} />);
        await user().click(screen.getByRole('button', { name: /4 problems/ }));

        expect(onOpenChange).toHaveBeenCalledOnce();
        expect(onOpenChange).toHaveBeenCalledWith(true);
        expect(screen.queryByRole('list')).not.toBeInTheDocument();

        rerender(<ProblemsList problems={problems} open onOpenChange={onOpenChange} />);

        expect(screen.getAllByRole('list').length).toBeGreaterThan(0);
    });

    it('says No problems when there are none, with nothing to fold', () => {
        render(<ProblemsList problems={[]} />);

        expect(screen.getByRole('heading', { name: 'No problems' })).toBeInTheDocument();
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
        expect(screen.queryByRole('list')).not.toBeInTheDocument();
    });

    it('shows nothing when there are none and the host asks for that', () => {
        render(<ProblemsList problems={[]} empty="hidden" />);

        expect(screen.queryByRole('region')).not.toBeInTheDocument();
        expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    });

    it('keys problems with no id by their place', () => {
        render(<ProblemsList problems={[{ severity: 'error', message: 'One.' }, { severity: 'error', message: 'Two.' }]} />);

        expect(within(screen.getByRole('list', { name: 'General' })).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['ErrorOne.', 'ErrorTwo.']);
    });

    it('lists a node and an edge that share an id apart, and selecting the edge gives the edge', async () => {
        const onSelect = vi.fn();
        const node: ProblemTarget = { id: '7', kind: 'Node', label: 'Start' };
        const edge: ProblemTarget = { id: '7', kind: 'Edge', label: 'Start → End' };
        const nowhere: Problem = { severity: 'error', message: 'Edge points nowhere.', target: edge };

        render(<ProblemsList problems={[{ severity: 'error', message: 'Node has no name.', target: node }, nowhere]} onSelect={onSelect} />);

        expect(screen.getByRole('list', { name: 'Node Start' })).toBeInTheDocument();
        expect(screen.getByRole('list', { name: 'Edge Start → End' })).toBeInTheDocument();

        await user().click(screen.getByRole('button', { name: named('Error Edge Start → End: Edge points nowhere.') }));

        expect(onSelect).toHaveBeenCalledWith(edge, nowhere);
    });

    it('wraps an element’s kind and name when they have no place to break, so they stay in the card', () => {
        const long = 'summarise_the_customer_requirements_and_draft_the_acceptance_criteria_for_release';

        render(<ProblemsList problems={[{ severity: 'error', message: 'm', target: { id: 't', kind: 'Stage', label: long } }]} />);

        expect(screen.getByText(long).closest('p')).toHaveClass('min-w-0', 'break-words');
    });

    it('keeps targets with no id apart, each under its own name, and gives each back when selected', async () => {
        const onSelect = vi.fn();
        const alpha = { kind: 'Stage', label: 'alpha' } as unknown as ProblemTarget;
        const beta = { kind: 'Stage', label: 'beta' } as unknown as ProblemTarget;

        render(
            <ProblemsList
                problems={[
                    { severity: 'error', message: 'About alpha.', target: alpha },
                    { severity: 'warning', message: 'About beta.', target: beta },
                ]}
                onSelect={onSelect}
            />,
        );

        expect(screen.getByRole('list', { name: 'Stage alpha' })).toBeInTheDocument();
        expect(screen.getByRole('list', { name: 'Stage beta' })).toBeInTheDocument();

        await user().click(screen.getByRole('button', { name: named('Warning Stage beta: About beta.') }));

        expect(onSelect).toHaveBeenCalledWith(beta, expect.objectContaining({ message: 'About beta.' }));
    });

    it('names a target with no label by its kind alone, never “undefined”', () => {
        render(<ProblemsList problems={[{ severity: 'error', message: 'No label.', target: { id: 't', kind: 'Stage' } as unknown as ProblemTarget }]} onSelect={vi.fn()} />);

        expect(screen.getByRole('list', { name: 'Stage' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: named('Error Stage: No label.') })).toBeInTheDocument();
        expect(document.body.textContent).not.toMatch(/undefined/);
    });

    it('shows a line only when it is a whole number from 1', () => {
        const lines = [0, -1, NaN, 1.5, null, '3', Infinity, 7];

        render(<ProblemsList problems={lines.map((line, index) => ({ severity: 'error', message: `M${index}.`, line }) as unknown as Problem)} />);

        expect(screen.getAllByText(/^line/)).toHaveLength(1);
        expect(screen.getByText('line 7')).toBeInTheDocument();
    });

    it('shows a target with no kind by its label alone', () => {
        render(<ProblemsList problems={[{ severity: 'error', message: 'The name is required.', target: name }]} onSelect={vi.fn()} />);

        expect(screen.getByRole('list', { name: 'Name' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: named('Error Name: The name is required.') })).toBeInTheDocument();
    });

    describe('naming a problem’s button', () => {
        it('names it from the label drawn above it, with no hidden copy of the label in each button', () => {
            const target: ProblemTarget = { id: 's', kind: 'Stage', label: 'x'.repeat(400) };
            const rows: Problem[] = Array.from({ length: 500 }, (_, index) => ({ severity: 'error', message: `m${index}`, target, ...(index === 7 && { line: 3 }) }));
            const { container } = render(<ProblemsList problems={rows} onSelect={vi.fn()} />);
            const button = screen.getByText('m7').closest('button')!;
            const label = screen.getByText('x'.repeat(400)).closest('p')!;

            expect(button).toHaveAccessibleName(/^Error Stage x{400} ?: m7 line 3$/);
            expect(button.getAttribute('aria-labelledby')!.split(' ')).toContain(label.id);
            expect(container.querySelector('button .sr-only')).toBeNull();
            expect(container.textContent!.length).toBeLessThan(400 + 500 * 40);
        });

        it('keeps the colon after the label inline and drawn at no size, so a browser puts no space before it in a name', () => {
            render(<ProblemsList problems={[problems[0]]} onSelect={vi.fn()} />);

            const colon = screen.getByText('review → ship').closest('p')!.lastElementChild!;

            // Chromium puts a space before an element that is not inline, such as sr-only's absolute one: `ship : To: …`.
            expect(colon).toHaveTextContent(/^:$/);
            expect(colon).toHaveClass('text-[0px]');
            expect(colon).not.toHaveClass('sr-only');
        });

        it('keeps the name of a button whose problem has a field, and of one whose target has no kind or no label', () => {
            render(
                <ProblemsList
                    problems={[
                        problems[0],
                        { severity: 'error', message: 'The name is required.', target: name },
                        { severity: 'warning', message: 'No label.', target: { id: 't', kind: 'Stage' } as unknown as ProblemTarget },
                    ]}
                    onSelect={vi.fn()}
                />,
            );

            expect(screen.getByText('No stage is named ship.').closest('button')).toHaveAccessibleName(/^Error Route review → ship ?: To ?: No stage is named ship\.$/);
            expect(screen.getByText('The name is required.').closest('button')).toHaveAccessibleName(/^Error Name ?: The name is required\.$/);
            expect(screen.getByText('No label.').closest('button')).toHaveAccessibleName(/^Warning Stage ?: No label\.$/);
        });
    });

    describe('after an update', () => {
        const rows = (group: string) =>
            within(screen.getByRole('list', { name: group }))
                .getAllByRole('listitem')
                .map((item) => item.textContent);
        const allRows = () => screen.getAllByRole('list', { name: /./ }).flatMap((list) => within(list).getAllByRole('listitem'));

        it('keeps the rows right when an id equals another problem’s place', () => {
            const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
            const a: Problem = { id: '1', severity: 'error', message: 'A.' };
            const b: Problem = { severity: 'warning', message: 'B.' };
            const c: Problem = { severity: 'error', message: 'C.' };

            try {
                const { rerender } = render(<ProblemsList problems={[a, b]} />);
                rerender(<ProblemsList problems={[b, a, c]} />);

                expect(screen.getByRole('heading', { name: '3 problems: 2 errors, 1 warning' })).toBeInTheDocument();
                expect(rows('General')).toEqual(['WarningB.', 'ErrorA.', 'ErrorC.']);
                expect(allRows()).toHaveLength(3);
                expect(errors).not.toHaveBeenCalled();
            } finally {
                errors.mockRestore();
            }
        });

        it('takes a fixed problem off the list when two problems share an id', () => {
            const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
            const stage: ProblemTarget = { id: 'stages.0', kind: 'Stage', label: 'a' };
            const server: Problem = { id: 'name', severity: 'error', message: 'Server: A.', target: stage };
            const client: Problem = { id: 'name', severity: 'warning', message: 'Client: B.', target: stage };
            const other: Problem = { id: 'other', severity: 'error', message: 'C.', target: stage };

            try {
                const { rerender } = render(<ProblemsList problems={[server, client, other]} />);
                rerender(<ProblemsList problems={[other, client]} />);

                expect(screen.getByRole('heading', { name: '2 problems: 1 error, 1 warning' })).toBeInTheDocument();
                expect(rows('Stage a')).toEqual(['ErrorC.', 'WarningClient: B.']);
                expect(screen.queryByText('Server: A.')).not.toBeInTheDocument();
            } finally {
                errors.mockRestore();
            }
        });

        it('draws as many rows as the heading counts, when ids repeat across the list', () => {
            const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
            const a: Problem = { id: 'r1', severity: 'error', message: 'A' };
            const b: Problem = { id: 'r2', severity: 'error', message: 'B' };
            const c: Problem = { id: 'r1', severity: 'warning', message: 'C' };

            try {
                const { rerender } = render(<ProblemsList problems={[a, b, c]} />);
                rerender(<ProblemsList problems={[b, c]} />);

                expect(screen.getByRole('heading', { name: '2 problems: 1 error, 1 warning' })).toBeInTheDocument();
                expect(allRows()).toHaveLength(2);
                expect(screen.queryByText('A')).not.toBeInTheDocument();
            } finally {
                errors.mockRestore();
            }
        });
    });

    describe('a long list', () => {
        const many = (length: number): Problem[] =>
            Array.from({ length }, (_, index) => ({
                id: `p${index}`,
                severity: index % 4 === 3 ? 'warning' : 'error',
                message: `Message ${index}.`,
                // Twenty to a group, one group after another, so the rows are drawn in this order.
                target: { id: `t${Math.floor(index / 20)}`, kind: 'Stage', label: `s${Math.floor(index / 20)}` },
            }));
        // The count of drawn rows comes first in each test: a role query over every row of a list
        // that draws them all walks each through jsdom's getComputedStyle, which takes minutes. With
        // hundreds of row buttons, the button is found by its text, not by role and name, for the same reason.
        const drawn = () => document.querySelectorAll('ul[aria-labelledby] > li').length;
        const showMore = (text: string) => screen.getByText(text, { selector: 'button' });

        it('draws 500 rows across the groups, under a heading that counts them all', () => {
            render(<ProblemsList problems={many(10_000)} />);

            expect(drawn()).toBe(500);
            expect(screen.getByRole('heading', { name: '10000 problems: 7500 errors, 2500 warnings' })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'Show 500 more' })).toBeInTheDocument();
            expect(screen.getByText('500 of 10000 shown')).toBeInTheDocument();
        });

        it('draws 500 more each time the button is pressed, and keeps focus on it', async () => {
            render(<ProblemsList problems={many(10_000)} onSelect={vi.fn()} />);

            expect(drawn()).toBe(500);

            const more = showMore('Show 500 more');

            expect(more).toHaveClass('focus-visible:outline-solid', 'focus-visible:outline-foreground');

            more.focus();
            await user().keyboard('{Enter}');

            expect(drawn()).toBe(1000);
            expect(more).toHaveFocus();
            expect(more).toHaveTextContent('Show 500 more');
            expect(screen.getByText('1000 of 10000 shown', { selector: 'span' })).toBeInTheDocument();
            expect(screen.getByRole('heading', { name: '10000 problems: 7500 errors, 2500 warnings' })).toBeInTheDocument();
        });

        it('says how many are shown after a press that keeps the button, and still says a new count', async () => {
            const { rerender } = render(<ProblemsList problems={many(10_000)} />);

            expect(drawn()).toBe(500);
            expect(screen.getByRole('status').textContent).toBe('');

            const more = showMore('Show 500 more');

            more.focus();
            await user().keyboard('{Enter}');

            expect(more).toHaveFocus();
            expect(screen.getByRole('status')).toHaveTextContent('1000 of 10000 shown');

            await user().keyboard('{Enter}');

            expect(screen.getByRole('status')).toHaveTextContent('1500 of 10000 shown');

            rerender(<ProblemsList problems={many(9_000)} />);

            expect(screen.getByRole('status')).toHaveTextContent('9000 problems: 6750 errors, 2250 warnings');
        });

        it('offers only as many more as are left, and when none are left sends focus to the first new row', async () => {
            render(<ProblemsList problems={many(700)} onSelect={vi.fn()} />);

            expect(drawn()).toBe(500);
            showMore('Show 200 more').focus();
            await user().keyboard('{Enter}');

            expect(drawn()).toBe(700);
            expect(screen.queryByText(/^Show \d+ more$/)).not.toBeInTheDocument();
            expect(document.activeElement).toHaveTextContent('Message 500.');
            expect(document.activeElement?.tagName).toBe('BUTTON');
        });

        it('sends focus to the first new row when the rows are text', async () => {
            render(<ProblemsList problems={many(501)} />);

            expect(drawn()).toBe(500);
            showMore('Show 1 more').focus();
            await user().keyboard('{Enter}');

            expect(drawn()).toBe(501);
            expect(document.activeElement).toHaveTextContent('Message 500.');
            expect(document.activeElement?.tagName).toBe('LI');
        });

        it('draws every row and no button when there are 500 or fewer', () => {
            render(<ProblemsList problems={many(500)} />);

            expect(drawn()).toBe(500);
            expect(screen.queryByRole('button', { name: /^Show/ })).not.toBeInTheDocument();
        });
    });

    describe('text from the data', () => {
        const hidden = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C​-‍⁠﻿]/;
        const isolated = (element: HTMLElement) => {
            expect(element.tagName).toBe('SPAN');
            expect(element).toHaveAttribute('dir', 'auto');
            expect(element).toHaveClass('[unicode-bidi:isolate]');
        };

        it('isolates the kind, the label, the field and the message each in its own span', () => {
            render(<ProblemsList problems={[problems[0]]} onSelect={vi.fn()} />);

            for (const piece of ['Route', 'review → ship', 'To', 'No stage is named ship.']) {
                isolated(screen.getByText(piece));
            }

            expect(screen.getByRole('button', { name: named('Error Route review → ship: To: No stage is named ship.') })).toBeInTheDocument();
        });

        it('keeps a right-to-left field apart from the message after it', () => {
            render(<ProblemsList problems={[{ severity: 'error', message: '3 stages have no route.', field: 'العنوان' }]} />);

            const field = screen.getByText('العنوان');
            const message = screen.getByText('3 stages have no route.');

            isolated(field);
            isolated(message);
            expect(field.contains(message) || message.contains(field)).toBe(false);
        });

        it('shows a bidi control in a kind as a mark, so it cannot turn the label round', () => {
            const { container } = render(
                <ProblemsList problems={[{ severity: 'error', message: 'm', target: { id: 's', kind: 'Stage\u202E', label: 'review' } }]} onSelect={vi.fn()} />,
            );

            expect(screen.getByRole('list', { name: 'Stage⟨U+202E⟩ review' })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: named('Error Stage⟨U+202E⟩ review: m') })).toBeInTheDocument();
            isolated(screen.getByText('review'));
            expect(container.textContent).not.toMatch(hidden);
        });

        it('shows a bidi control in a field as a mark, so it cannot turn the message round', () => {
            const { container } = render(<ProblemsList problems={[{ severity: 'error', message: 'No stage is named ship.', field: 'To\u202E' }]} />);

            isolated(screen.getByText('To⟨U+202E⟩'));
            isolated(screen.getByText('No stage is named ship.'));
            expect(container.textContent).not.toMatch(hidden);
        });

        it('shows a bidi control inside a message as a mark, so a name cannot rewrite the rest of it', () => {
            const { container } = render(<ProblemsList problems={[{ severity: 'error', message: 'No stage is named x\u202E.devas eb nac wolf ehT' }]} />);

            expect(screen.getByText('No stage is named x⟨U+202E⟩.devas eb nac wolf ehT')).toBeInTheDocument();
            expect(container.textContent).not.toMatch(hidden);
        });

        it('tells apart two labels that differ only by a zero-width character', () => {
            render(
                <ProblemsList
                    problems={[
                        { severity: 'error', message: 'A.', target: { id: 's1', kind: 'Stage', label: 'review' } },
                        { severity: 'warning', message: 'B.', target: { id: 's2', kind: 'Stage', label: 're​view' } },
                    ]}
                />,
            );

            expect(screen.getByRole('list', { name: 'Stage review' })).toBeInTheDocument();
            expect(screen.getByRole('list', { name: 'Stage re⟨U+200B⟩view' })).toBeInTheDocument();
        });

        it('tells apart two labels that differ only by an invisible operator', () => {
            render(
                <ProblemsList
                    problems={[
                        { severity: 'error', message: 'A.', target: { id: 's1', kind: 'Stage', label: 'review' } },
                        { severity: 'warning', message: 'B.', target: { id: 's2', kind: 'Stage', label: 're\u2061view' } },
                    ]}
                />,
            );

            expect(screen.getByRole('list', { name: 'Stage review' })).toBeInTheDocument();
            expect(screen.getByRole('list', { name: 'Stage re⟨U+2061⟩view' })).toBeInTheDocument();
        });

        it('draws a Persian message and label with their joiners, unmarked', () => {
            const message = 'این مرحله هرگز اجرا نمی\u200Cشود.';
            const label = 'بررسی\u200Cها';

            render(<ProblemsList problems={[{ severity: 'error', message, target: { id: 's', kind: 'Stage', label } }]} />);

            expect(screen.getByText(message)).toBeInTheDocument();
            expect(screen.getByRole('list', { name: `Stage ${label}` })).toBeInTheDocument();
        });

        it('shows a label of only zero-width characters as marks, not as nothing', () => {
            render(<ProblemsList problems={[{ severity: 'error', message: 'A.', target: { id: 's', kind: 'Stage', label: '​‌' } }]} />);

            expect(screen.getByRole('list', { name: 'Stage ⟨U+200B⟩⟨U+200C⟩' })).toBeInTheDocument();
        });

        it('draws a label of 100,000 zero-width characters as one mark, counted as far as it reads, and cut', () => {
            render(<ProblemsList problems={[{ severity: 'error', message: 'A.', target: { id: 's', kind: 'Stage', label: '​'.repeat(100_000) } }]} />);

            expect(screen.getByRole('list', { name: 'Stage ⟨U+200B ×10,000+⟩…' })).toBeInTheDocument();
        });

        it('draws at most 500 characters of a 1,000,000-character label or message', () => {
            const { container } = render(
                <ProblemsList problems={[{ severity: 'error', message: 'm'.repeat(1_000_000), target: { id: 's', kind: 'Stage', label: 'x'.repeat(1_000_000) } }]} />,
            );

            expect(screen.getByText(`${'x'.repeat(499)}…`)).toBeInTheDocument();
            expect(screen.getByText(`${'m'.repeat(499)}…`)).toBeInTheDocument();
            expect(container.textContent!.length).toBeLessThan(2_000);
        });

        it('aligns buttons to the start of the line, so they follow a right-to-left page', () => {
            render(<ProblemsList problems={problems} onSelect={vi.fn()} />);

            for (const button of screen.getAllByRole('button')) {
                expect(button).toHaveClass('text-start');
                expect(button.className).not.toMatch(/\btext-left\b/);
            }
        });
    });

    describe('entries from JSON', () => {
        it('leaves out an entry that is not a problem, and counts and draws the rest', () => {
            // eslint-disable-next-line no-sparse-arrays
            const entries = [null, undefined, 5, 'Not a problem.', , { severity: 'error', message: 'A.' }, { severity: 'warning', message: 'B.', target: name }];

            expect(() => render(<ProblemsList problems={entries as unknown as Problem[]} onSelect={vi.fn()} />)).not.toThrow();
            expect(screen.getByRole('heading', { name: '2 problems: 1 error, 1 warning' })).toBeInTheDocument();
            expect(screen.getByText('A.')).toBeInTheDocument();
            expect(screen.getByText('B.')).toBeInTheDocument();
            expect(screen.queryByText('Not a problem.')).not.toBeInTheDocument();
        });

        it('draws a problem whose id is not text or a number', () => {
            const odd = JSON.parse('{"toString":0}');
            const entries = [
                { id: odd, severity: 'error', message: 'A.', target: name },
                { id: [odd], severity: 'error', message: 'B.' },
                { id: Object.create(null), severity: 'warning', message: 'C.' },
                { id: 7, severity: 'warning', message: 'D.' },
            ];

            expect(() => render(<ProblemsList problems={entries as unknown as Problem[]} onSelect={vi.fn()} />)).not.toThrow();

            for (const message of ['A.', 'B.', 'C.', 'D.']) {
                expect(screen.getByText(message)).toBeInTheDocument();
            }
        });
    });

    describe('a severity it does not know', () => {
        const levels: [string, unknown][] = [
            ['info', 'info'],
            ['missing', undefined],
            ['null', null],
            ['__proto__', '__proto__'],
            ['constructor', 'constructor'],
            ['toString', 'toString'],
        ];

        it.each(levels)('shows %s as an Error rather than failing to draw', (_name, severity) => {
            render(<ProblemsList problems={[{ id: 'a', severity, message: 'Heads up.' } as unknown as Problem]} />);

            expect(screen.getByText('Error')).toBeInTheDocument();
            expect(screen.getByText('Heads up.')).toBeInTheDocument();
        });

        it('counts each of them as an error in the heading', () => {
            const unknown = levels.map(([, severity], index) => ({ severity, message: `M${index}.` }) as unknown as Problem);

            render(<ProblemsList problems={[{ severity: 'warning', message: 'W.' }, ...unknown]} />);

            expect(screen.getByRole('heading', { name: '7 problems: 6 errors, 1 warning' })).toBeInTheDocument();
            expect(screen.getAllByText('Error')).toHaveLength(6);
            expect(screen.getAllByText('Warning')).toHaveLength(1);
        });

        it('draws a message, field, kind or label only when it is text', () => {
            const odd = { severity: 'error', message: { text: 'x' }, field: 7, target: { id: 't', kind: ['K'], label: { a: 1 } } };

            render(<ProblemsList problems={[odd as unknown as Problem, { severity: 'warning', message: 'Fine.' }]} onSelect={vi.fn()} />);

            expect(screen.getByRole('heading', { name: '2 problems: 1 error, 1 warning' })).toBeInTheDocument();
            expect(screen.getByText('Fine.')).toBeInTheDocument();
            expect(screen.getByText('Error')).toBeInTheDocument();
        });
    });

    describe('announcing the count', () => {
        const status = () => screen.getByRole('status');

        it('announces nothing on the first render, even with problems, so a page that loads with them is not talked over', () => {
            render(<ProblemsList problems={problems} />);

            expect(status()).toHaveAttribute('aria-live', 'polite');
            expect(status()).toHaveTextContent(/^$/);
        });

        it('announces nothing when it hydrates the server’s HTML with problems', async () => {
            const host = document.createElement('div');
            const recoverable = vi.fn();
            let root: Root | undefined;

            host.innerHTML = renderToString(<ProblemsList problems={problems} />);
            document.body.append(host);

            try {
                await act(async () => {
                    root = hydrateRoot(host, <ProblemsList problems={problems} />, { onRecoverableError: recoverable });
                });

                expect(host.querySelector('[role="status"]')).toHaveTextContent(/^$/);
                expect(recoverable).not.toHaveBeenCalled();
            } finally {
                act(() => root?.unmount());
                host.remove();
            }
        });

        it('announces the count when problems come after a first render with none, as after a failed save', () => {
            const { rerender } = render(<ProblemsList problems={[]} empty="hidden" />);

            rerender(<ProblemsList problems={problems.slice(0, 3)} empty="hidden" />);

            expect(status()).toHaveTextContent('3 problems: 2 errors, 1 warning');
        });

        it('with empty="hidden" and none, draws only the live region, which takes no space and drops the host’s class', () => {
            const { container, rerender } = render(<ProblemsList problems={[]} empty="hidden" className="mt-6 p-4" />);
            const root = container.firstElementChild as HTMLElement;

            expect(root.className).not.toMatch(/mt-6|p-4|text-sm/);
            expect(root).toHaveClass('contents');
            expect([...root.children]).toEqual([status()]);

            rerender(<ProblemsList problems={problems} empty="hidden" className="mt-6 p-4" />);

            expect(container.firstElementChild).toBe(root);
            expect(root).toHaveClass('mt-6', 'p-4');
            expect(root).not.toHaveClass('contents');
        });

        it('announces nothing when the list first shows none', () => {
            render(<ProblemsList problems={[]} />);

            expect(status()).toHaveTextContent(/^$/);
        });

        it('announces a change of count once, and nothing when only the render repeats', () => {
            const { rerender } = render(<ProblemsList problems={problems} />);
            const changes: MutationRecord[] = [];
            const observer = new MutationObserver((records) => changes.push(...records));
            observer.observe(status(), { childList: true, characterData: true, subtree: true });

            rerender(<ProblemsList problems={[...problems]} />);
            act(() => void observer.takeRecords().forEach((record) => changes.push(record)));

            expect(changes).toEqual([]);

            rerender(<ProblemsList problems={problems.slice(0, 2)} />);

            expect(status()).toHaveTextContent('2 problems: 1 error, 1 warning');

            rerender(<ProblemsList problems={[]} empty="hidden" />);

            expect(status()).toHaveTextContent('No problems');
            observer.disconnect();
        });

        it('keeps the same live region when the list hides itself, so the change to none is heard', () => {
            const { rerender } = render(<ProblemsList problems={problems} empty="hidden" />);
            const region = status();

            rerender(<ProblemsList problems={[]} empty="hidden" />);

            expect(status()).toBe(region);
            expect(region).toHaveTextContent('No problems');
        });
    });
});
