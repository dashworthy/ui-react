import { composeStories } from '@storybook/react-vite';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunSequence, RunStatus, SequenceMessage, SequenceParticipant } from '../../lib/runs/types';
import { SequenceDiagram } from './sequence-diagram';
import * as stories from './sequence-diagram.stories';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

const worker = (id: string): SequenceParticipant => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1), kind: 'worker' });

const message = (id: string, from: string, to: string, extra: Partial<SequenceMessage> = {}): SequenceMessage => ({
    id,
    from,
    to,
    label: id,
    ...extra,
});

const three = (...messages: SequenceMessage[]): RunSequence => ({
    participants: [worker('edit'), worker('verify'), worker('publish')],
    messages,
});

const row = (id: string) => document.querySelector<HTMLElement>(`[data-message-id="${id}"]`)!;

/** What takes focus and selects a row: its select button. */
const selector = (id: string) => row(id).querySelector<HTMLElement>('[data-part="select"]') ?? row(id);

const selectors = () =>
    [...document.querySelectorAll<HTMLElement>('[data-message-id]')].map(
        (element) => element.querySelector<HTMLElement>('[data-part="select"]') ?? element,
    );

afterEach(() => {
    vi.restoreAllMocks();
});

/*
 | With onSelect, a row is not an option of a list box holding buttons, as
 | ARIA gives an option's children no roles of their own. Each row has a
 | select button, its words as its name, beside its answer and steering
 | buttons, and the arrow keys move between the select buttons.
 */
describe('SequenceDiagram select buttons', () => {
    it('gives each row a select button beside its own buttons, and no option holds a button', () => {
        render(
            <SequenceDiagram
                sequence={three(
                    message('ask', 'edit', 'verify', { status: 'needs-person', at: at(0) }),
                    message('run', 'edit', 'verify', { status: 'running', at: at(1) }),
                )}
                now={T0 + 5_000}
                onSelect={vi.fn()}
                onAnswer={vi.fn()}
                onSteer={vi.fn()}
                selectedId="run"
            />,
        );

        expect(document.querySelectorAll('[role="option"] button')).toHaveLength(0);
        expect(screen.getByRole('button', { name: /^Edit to Verify, call: ask\./ })).toHaveAttribute('data-part', 'select');
        expect(selector('run')).toHaveAttribute('aria-current', 'true');
        expect(selector('ask')).not.toHaveAttribute('aria-current');
        expect(screen.getByRole('button', { name: 'Approve ask' })).toBeInTheDocument();
    });

    it('is one tab stop, moved through with the arrow keys, Home and End', async () => {
        const user = userEvent.setup();

        render(
            <SequenceDiagram
                sequence={three(message('a', 'edit', 'verify'), message('b', 'verify', 'publish'), message('c', 'publish', 'edit'))}
                onSelect={vi.fn()}
            />,
        );

        expect(selectors().map((element) => element.tabIndex)).toEqual([0, -1, -1]);

        await user.tab();
        expect(selector('a')).toHaveFocus();

        await user.keyboard('{ArrowDown}');
        expect(selector('b')).toHaveFocus();
        expect(selectors().map((element) => element.tabIndex)).toEqual([-1, 0, -1]);

        await user.keyboard('{End}');
        expect(selector('c')).toHaveFocus();

        await user.keyboard('{Home}');
        expect(selector('a')).toHaveFocus();
    });
});

/*
 | Ids are meant to be unique. Where two messages share one, the first is
 | drawn and the later one left out, as #26 keeps the first node of an id,
 | so the arrow keys, the selection and the tab stop each find one row.
 */
describe('SequenceDiagram duplicate ids', () => {
    it('keeps the first message of an id, so the arrow keys reach every row', async () => {
        const user = userEvent.setup();
        const error = vi.spyOn(console, 'error');
        const onSelect = vi.fn();

        render(
            <SequenceDiagram
                sequence={three(
                    message('m1', 'edit', 'verify', { label: 'one' }),
                    message('dup', 'edit', 'verify', { label: 'two' }),
                    message('dup', 'edit', 'verify', { label: 'three' }),
                    message('m4', 'edit', 'verify', { label: 'four' }),
                )}
                onSelect={onSelect}
            />,
        );

        expect([...document.querySelectorAll<HTMLElement>('[data-message-id]')].map((element) => element.dataset.messageId)).toEqual([
            'm1',
            'dup',
            'm4',
        ]);
        expect(screen.queryByText('three')).toBeNull();

        await user.click(screen.getByText('two'));
        await user.keyboard('{ArrowDown}');

        expect(selector('m4')).toHaveFocus();
        expect(selectors().filter((element) => element.tabIndex === 0)).toHaveLength(1);
        expect(selectors().filter((element) => element.getAttribute('aria-current') === 'true' || element.getAttribute('aria-selected') === 'true')).toHaveLength(1);
        expect(error.mock.calls.filter(([text]) => String(text).includes('same key'))).toEqual([]);
    });

    it('selects a message whose id is a number with Enter', async () => {
        const user = userEvent.setup();
        const onSelect = vi.fn();
        const numbered = { ...message('x', 'edit', 'verify', { label: 'numbered' }), id: 5 as unknown as string };

        render(<SequenceDiagram sequence={three(message('a', 'edit', 'verify'), numbered)} onSelect={onSelect} />);

        act(() => selector('a').focus());
        await user.keyboard('{ArrowDown}');
        expect(selector('5')).toHaveFocus();

        await user.keyboard('{Enter}');

        expect(onSelect).toHaveBeenCalledWith(numbered);
    });
});

/*
 | An answer or a steer moves a message on, and the button pressed goes
 | with the status it belonged to. Focus goes back to the row, as #26's run
 | tree gives it back to the card, not to the page.
 */
describe('SequenceDiagram focus after an answer or a steer', () => {
    const cases: { press: string; from: RunStatus; to: RunStatus }[] = [
        { press: 'Stop a', from: 'running', to: 'stopped' },
        { press: 'Retry a', from: 'failed', to: 'running' },
        { press: 'Approve a', from: 'needs-person', to: 'done' },
        { press: 'Reject a', from: 'needs-person', to: 'failed' },
    ];

    it.each(cases.flatMap((one) => [{ ...one, selectable: true }, { ...one, selectable: false }]))(
        'gives focus back to the row after $press moves it on (selectable: $selectable)',
        async ({ press, from, to, selectable }) => {
            const user = userEvent.setup();
            const props = {
                onAnswer: vi.fn(),
                onSteer: vi.fn(),
                onSelect: selectable ? vi.fn() : undefined,
            };
            const data = (status: RunStatus) =>
                three(message('a', 'edit', 'verify', { status, at: at(0) }), message('b', 'verify', 'publish', { at: at(1) }));
            const { rerender } = render(<SequenceDiagram sequence={data(from)} now={T0 + 5_000} {...props} />);

            await user.click(screen.getByRole('button', { name: press }));
            rerender(<SequenceDiagram sequence={data(to)} now={T0 + 5_000} {...props} />);

            expect(document.activeElement).not.toBe(document.body);
            expect(selectable ? selector('a') : row('a')).toHaveFocus();
        },
    );
});

describe('SequenceDiagram selection mark', () => {
    /* #26's C4: a selected row keeps a mark of its own, a solid outline outside it, apart from the focus outline inside it. */
    it('marks the selected row in the primary colour', () => {
        render(<SequenceDiagram sequence={three(message('a', 'edit', 'verify'), message('b', 'verify', 'publish'))} onSelect={vi.fn()} selectedId="b" />);

        expect(row('b').className.split(' ')).toEqual(expect.arrayContaining(['outline-solid', '[outline-width:2px]', 'outline-primary']));
        expect(row('a').className.split(' ')).not.toContain('outline-primary');
    });
});

describe('SequenceDiagram stories', () => {
    /* The story focuses its first row the way a person would, by Tab, so React warns of nothing. */
    it('walks the Selecting story with no act() warning', async () => {
        const error = vi.spyOn(console, 'error');
        const { Selecting } = composeStories(stories);
        const { container } = render(<Selecting />);

        await Selecting.play?.({ canvasElement: container });

        expect(error.mock.calls.filter(([text]) => String(text).includes('act('))).toEqual([]);
    });
});
