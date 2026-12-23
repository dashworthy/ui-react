import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clickClock, SETTLE_MS } from '../../lib/runs/settled-click';
import type { RunNode, RunStatus } from '../../lib/runs/types';
import { hiddenFromAssistiveTech, inShadow } from '../../test-shadow';
import { RunCrew, TELL_MS } from './crew';
import { crewRun, largeCrew, teamsCrew } from './crew-fixtures';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

const node = (id: string, status: RunStatus, extra: Partial<RunNode> = {}): RunNode => ({ id, name: id, status, ...extra });

/** The tree item of the card named `name`. */
const item = (name: string) => screen.getByRole('treeitem', { name: new RegExp(`^${name},`) });

/** The card of the member with `id`, without the cards under it. */
const card = (id: string) => document.querySelector<HTMLElement>(`[data-node-id="${id}"] > [data-slot="crew-card"]`)!;

/** A part of the card of the member with `id`. */
const part = (id: string, name: string) => card(id).querySelector<HTMLElement>(`[data-part="${name}"]`)!;

/** The ids of the members drawn directly under `id`, in order. */
const membersOf = (id: string) =>
    [...document.querySelectorAll<HTMLElement>(`[data-node-id="${id}"] > [data-part="branches"] > [role="group"] > [role="treeitem"]`)].map((child) => child.dataset.nodeId);

const dialog = () => screen.getByRole('dialog');
const announcer = () => document.querySelector('[data-slot="run-crew-announcer"]')!;

/** The crew with its member `id` changed. */
const withMember = (run: RunNode, id: string, extra: Partial<RunNode>): RunNode => ({
    ...run,
    children: run.children!.map((child) => (child.id === id ? { ...child, ...extra } : child)),
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

/*
 | A pointer's click on a button that answers or steers counts only half a
 | second after it appeared. The guard's clock moves on a second each time
 | it is read, so the clicks here count; a test of the guard sets it itself.
 */
beforeEach(() => {
    let ms = 0;

    vi.spyOn(clickClock, 'now').mockImplementation(() => (ms += 1_000));
});

describe('RunCrew layout', () => {
    it('draws the lead over its members as a tree, each card named by its name and status', () => {
        render(<RunCrew run={crewRun(T0)} now={T0} />);

        const tree = screen.getByRole('tree', { name: 'Lead' });

        expect(item('Lead').parentElement).toBe(tree);
        expect(item('Lead')).toHaveAttribute('aria-level', '1');
        expect(membersOf('lead')).toEqual(['research', 'compare', 'review', 'chart', 'publish']);
        expect(membersOf('research')).toEqual(['fetch', 'read']);
        expect(item('Fetch')).toHaveAttribute('aria-level', '3');
        expect(item('Compare')).toHaveAttribute('aria-posinset', '2');
        expect(item('Compare')).toHaveAttribute('aria-setsize', '5');
        expect(item('Review')).toHaveAccessibleName('Review, Needs you');
        expect(item('Research')).toHaveAttribute('aria-expanded', 'true');
        expect(item('Compare')).not.toHaveAttribute('aria-expanded');
        expect(item('Compare')).toHaveAttribute('aria-haspopup', 'dialog');
    });

    it('shows on a card its caption, status, activity and context, and on its tray its tools and last handoff', () => {
        render(<RunCrew run={crewRun(T0)} now={T0} />);

        expect(part('compare', 'caption')).toHaveTextContent('large model');
        expect(card('compare').querySelector('[data-slot="badge"]')).toHaveTextContent('Running');
        expect(part('compare', 'activity')).toHaveTextContent('Lining up 6 plans by price');
        expect(within(card('compare')).getByRole('meter', { name: 'Context' })).toHaveAttribute('aria-valuetext', '193k of 200k tokens');
        expect(part('compare', 'context')).toHaveTextContent('193k/200k');
        expect(part('compare', 'handoff')).toHaveTextContent('Research: 14 sources, 6 with prices');
        // Four tools: three by name, and the rest counted.
        expect(within(part('research', 'tools')).getAllByRole('listitem').map((tool) => tool.textContent)).toEqual(['web search', 'fetch', 'read', '+1']);
        expect(part('research', 'tools')).toHaveAttribute('title', '\u2068web search\u2069, \u2068fetch\u2069, \u2068read\u2069, \u2068notes\u2069');
    });

    it('warns in the context bar’s colour at 80% and 95% full', () => {
        render(<RunCrew run={crewRun(T0)} now={T0} />);

        const level = (id: string) => within(card(id)).getByRole('meter').dataset.level;

        expect([level('lead'), level('research'), level('compare')]).toEqual(['ok', 'high', 'full']);
        expect(part('research', 'context').querySelector('[data-part="context-fill"]')).toHaveStyle({ width: '83%' });
    });

    /*
     | A card's lines keep their height whether their value is there or not,
     | so a value that comes or goes moves no card and no line.
     */
    it('keeps every line of a card, so a card with nothing to show stands as tall as one with all', () => {
        render(<RunCrew run={crewRun(T0)} now={T0} />);

        const lines = (id: string) => [...card(id).querySelectorAll<HTMLElement>('[data-part]')].filter((line) => line.classList.contains('h-4')).map((line) => line.dataset.part);

        expect(lines('publish')).toEqual(['caption', 'activity', 'context', 'tools', 'handoff']);
        expect(lines('publish')).toEqual(lines('compare'));
        expect(part('publish', 'activity')).toBeEmptyDOMElement();
        expect(part('publish', 'handoff')).toBeEmptyDOMElement();
    });

    it('describes each card to a screen reader by what it shows', () => {
        render(<RunCrew run={crewRun(T0)} now={T0} />);

        /* jsdom's description puts a space round an inline element's edge, which a browser does not: the pattern allows one. */
        expect(item('Compare')).toHaveAccessibleDescription(
            /^large model Lining up 6 plans by price Context: 193k of 200k tokens table notes Last handoff, from Research ?: 14 sources, 6 with prices ?$/,
        );
        expect(item('Publish')).toHaveAccessibleDescription(/^small model ?$/);
        expect(item('Chart')).toHaveAccessibleDescription(/^small model Attempt 2 Gave up after 3 tries plot ?$/);
    });

    it('counts the crew, the lead among it, and the members running, needing a person and failed, then its cost and tokens', () => {
        render(<RunCrew run={crewRun(T0)} now={T0} />);

        const summary = document.querySelector<HTMLElement>('[data-slot="run-crew-summary"]')!;

        expect(within(summary).getByText('8 in the crew')).toBeInTheDocument();
        expect(summary.querySelector('[data-count="running"]')).toHaveTextContent('2 running');
        expect(summary.querySelector('[data-count="needs-person"]')).toHaveTextContent('1 needs you');
        expect(summary.querySelector('[data-count="failed"]')).toHaveTextContent('1 failed');
        expect(summary.querySelector('[data-count="usage"]')).toHaveTextContent('$0.69 · 109k tokens');
        // The bar is not a live region: the announcer says what changed.
        expect(summary.querySelector('[aria-live]')).toBeNull();
        expect(summary).not.toHaveAttribute('aria-live');
    });

    it('says when the lead has no members yet', () => {
        render(<RunCrew run={node('lead', 'not-started')} />);

        expect(screen.getByText('No members yet.')).toBeInTheDocument();
        expect(item('lead')).not.toHaveAttribute('aria-expanded');
    });

    it('lays out in rows when wide, and indents each level when its box is under 42rem', () => {
        render(<RunCrew run={crewRun(T0)} now={T0} />);

        expect(document.querySelector('[data-slot="run-crew"]')).toHaveClass('@container');
        // Narrow, a card fills the width, down to 10rem deep in the crew: a phone at 320px holds three levels.
        expect(card('compare')).toHaveClass('w-60', '@max-2xl:w-full', '@max-2xl:min-w-40');
        expect(item('Research').querySelector(':scope > [data-part="branches"] > [role="group"]')).toHaveClass('flex', '@max-2xl:flex-col');
        expect(item('Fetch')).toHaveClass('pt-6', '@max-2xl:pl-5');
        expect(item('Fetch').querySelector(':scope > [data-part="drop"]')).toHaveClass('left-1/2', '@max-2xl:left-0', '@max-2xl:border-b');
    });

    it('draws the bar to a member’s neighbours, and none past the first and the last', () => {
        render(<RunCrew run={crewRun(T0)} now={T0} />);

        const lines = (id: string) => [...document.querySelectorAll(`[data-node-id="${id}"] > [data-part^="bus"], [data-node-id="${id}"] > [data-part="drop"]`)].map((line) => line.getAttribute('data-part'));

        expect(lines('research')).toEqual(['bus-right', 'drop']);
        expect(lines('compare')).toEqual(['bus-left', 'bus-right', 'drop']);
        expect(lines('publish')).toEqual(['bus-left', 'drop']);
        expect(lines('lead')).toEqual([]);
        // A muted member's line in is dashed.
        expect(document.querySelector('[data-node-id="publish"] > [data-part="drop"]')).toHaveClass('border-dashed');
    });
});

describe('RunCrew details', () => {
    it('opens a member’s details on a click, with what it says, and calls onSelect', async () => {
        const user = userEvent.setup();
        const onSelect = vi.fn();
        const run = crewRun(T0);

        render(<RunCrew run={run} now={T0} timeZone="UTC" onSelect={onSelect} />);

        await user.click(part('chart', 'name'));

        expect(onSelect).toHaveBeenCalledWith(run.children![3]);
        expect(dialog()).toHaveAccessibleName('Chart: Failed');
        expect(dialog()).toHaveAccessibleDescription('Why it failed: The plotting tool timed out three times.');

        const facts = Object.fromEntries(
            within(dialog())
                .getAllByRole('term')
                .map((term) => [term.textContent, term.nextElementSibling!.textContent]),
        );

        // The caption (a model, a role) stands under the name, and the facts under what it says.
        expect(dialog().querySelector('[data-part="caption"]')).toHaveTextContent('small model');
        expect(facts).toEqual({
            Visit: 'Attempt 2',
            Time: '1m 20s, from 1:56:40 PM to 1:58:00 PM',
            Activity: 'Gave up after 3 tries',
            Usage: '$0.02 · 2.1k tokens',
            Tools: 'plot',
        });
    });

    it('lists a lead’s usage with its members’, and the last handoff with its giver and time', async () => {
        const user = userEvent.setup();

        render(<RunCrew run={crewRun(T0)} now={T0} timeZone="UTC" />);

        await user.click(part('research', 'name'));

        const fact = (term: string) => within(dialog()).getByText(term, { selector: 'dt' }).nextElementSibling!;

        expect(fact('Usage')).toHaveTextContent('$0.31 · 52k tokens');
        expect(fact('With its members')).toHaveTextContent('$0.31 · 52k tokens');
        expect(fact('Context')).toHaveTextContent('166k of 200k tokens (83%)');
        expect(fact('Tools')).toHaveTextContent('web searchfetchreadnotes');
        expect(fact('Last handoff')).toHaveTextContent('From Lead, at 1:54:04 PM: Find recent pricing pages');
    });

    it('ticks a live member’s time in its details, and no card', () => {
        vi.useFakeTimers();
        vi.setSystemTime(T0);

        render(<RunCrew run={crewRun(T0)} timeZone="UTC" />);

        fireEvent.click(part('compare', 'name'));

        const time = () => within(dialog()).getByText('Time', { selector: 'dt' }).nextElementSibling!;

        expect(time()).toHaveTextContent('3m 30s so far, since 1:56:30 PM');

        act(() => vi.advanceTimersByTime(30_000));

        expect(time()).toHaveTextContent('4m 00s so far, since 1:56:30 PM');
    });

    it('opens on Enter or Space, once for a key held down, and gives focus back to the card on Escape', async () => {
        const user = userEvent.setup();

        render(<RunCrew run={crewRun(T0)} now={T0} />);

        act(() => item('Review').focus());
        fireEvent.keyDown(item('Review'), { key: 'Enter' });

        expect(dialog()).toHaveAccessibleName('Review: Needs you');
        // It opens with focus on what it says, so a held key presses nothing.
        expect(within(dialog()).getByText(/What it asks/)).toHaveFocus();

        await user.keyboard('{Escape}');

        expect(screen.queryByRole('dialog')).toBeNull();
        expect(item('Review')).toHaveFocus();

        fireEvent.keyDown(item('Review'), { key: ' ', repeat: true });
        expect(screen.queryByRole('dialog')).toBeNull();

        fireEvent.keyDown(item('Review'), { key: ' ' });
        expect(dialog()).toBeInTheDocument();
    });

    it('shows no buttons without onAnswer or onSteer', async () => {
        const user = userEvent.setup();

        render(<RunCrew run={crewRun(T0)} now={T0} />);

        await user.click(part('review', 'name'));

        expect(within(dialog()).queryByRole('button', { name: /Approve|Reject|Stop|Retry|Message/ })).toBeNull();
    });

    it.each([
        ['compare', 'Compare', ['Stop Compare', 'Message']],
        ['chart', 'Chart', ['Retry Chart', 'Message']],
        ['research', 'Research', ['Message']],
        ['publish', 'Publish', ['Message']],
        ['review', 'Review', ['Approve', 'Reject', 'Stop Review', 'Message']],
    ])('offers %s what its status takes', async (id, _name, buttons) => {
        const user = userEvent.setup();

        render(<RunCrew run={crewRun(T0)} now={T0} onAnswer={vi.fn()} onSteer={vi.fn()} />);

        await user.click(part(id, 'name'));

        const names = within(dialog().querySelector<HTMLElement>('[data-part="actions"]')!)
            .getAllByRole('button')
            .map((button) => button.getAttribute('aria-label') ?? button.textContent);

        expect(names).toEqual(buttons);
    });

    it('sends a message on Enter, trimmed, closes the details, gives focus back, and tells a screen reader within a second', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();
        const run = crewRun(T0);

        render(<RunCrew run={run} now={T0} onSteer={onSteer} />);

        await user.click(part('compare', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: 'Message' }));

        const field = within(dialog()).getByRole('textbox', { name: 'Message to Compare' });

        expect(field).toHaveFocus();

        await user.type(field, '  Keep it to three plans  {Enter}');

        expect(onSteer).toHaveBeenCalledTimes(1);
        expect(onSteer).toHaveBeenCalledWith(run.children![1], { type: 'message', text: 'Keep it to three plans' });
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(item('Compare')).toHaveFocus();

        await act(() => new Promise((resolve) => setTimeout(resolve, TELL_MS + 50)));

        expect(announcer()).toHaveTextContent('Message sent to Compare.');
    });

    it('sends no empty message, and Escape closes the field before the details', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();

        render(<RunCrew run={crewRun(T0)} now={T0} onSteer={onSteer} />);

        await user.click(part('compare', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: 'Message' }));
        await user.type(within(dialog()).getByRole('textbox'), '   {Enter}');
        await user.click(within(dialog()).getByRole('button', { name: 'Send' }));

        expect(onSteer).not.toHaveBeenCalled();
        expect(within(dialog()).getByRole('button', { name: 'Send' })).toHaveAttribute('aria-disabled', 'true');

        await user.keyboard('{Escape}');

        expect(within(dialog()).queryByRole('textbox')).toBeNull();
        expect(within(dialog()).getByRole('button', { name: 'Message' })).toHaveFocus();

        await user.keyboard('{Escape}');

        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('sends one answer: its gate takes no other until answerError, which shows under the card and lets it answer again', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();

        function Host({ error }: { error: string | null }) {
            return <RunCrew run={crewRun(T0)} now={T0} onAnswer={onAnswer} answerError={error} />;
        }

        const { rerender } = render(<Host error={null} />);

        await user.click(part('review', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: 'Approve' }));

        expect(onAnswer).toHaveBeenCalledTimes(1);
        expect(onAnswer.mock.calls[0][1]).toBe('approve');
        expect(screen.queryByRole('dialog')).toBeNull();

        await user.click(part('review', 'name'));

        const approving = within(dialog()).getByRole('button', { name: 'Approving…' });

        expect(approving).toHaveAttribute('aria-disabled', 'true');
        await user.click(within(dialog()).getByRole('button', { name: 'Rejecting…'.replace('Rejecting…', 'Reject') }));
        expect(onAnswer).toHaveBeenCalledTimes(1);

        await user.keyboard('{Escape}');
        rerender(<Host error="The gate was already answered" />);

        const under = item('Review').querySelector<HTMLElement>(':scope > div [data-part="not-taken"]')!;

        expect(under).toHaveTextContent('The answer was not taken');
        expect(under).toHaveTextContent('The gate was already answered');

        await user.click(part('review', 'name'));
        expect(within(dialog()).getByRole('alert')).toHaveTextContent('The gate was already answered');
        await user.click(within(dialog()).getByRole('button', { name: 'Reject' }));
        expect(onAnswer).toHaveBeenCalledTimes(2);
    });

    it('puts a message the host did not take back in the field, and says so under the card', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();

        function Host({ error }: { error: string | null }) {
            return <RunCrew run={crewRun(T0)} now={T0} onSteer={onSteer} steerError={error} />;
        }

        const { rerender } = render(<Host error={null} />);

        await user.click(part('compare', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: 'Message' }));
        await user.type(within(dialog()).getByRole('textbox'), 'Keep it short{Enter}');
        rerender(<Host error="The worker has gone" />);

        expect(item('Compare').querySelector(':scope > div [data-part="not-taken"]')).toHaveTextContent('The message was not sent');

        await user.click(part('compare', 'name'));

        expect(within(dialog()).getByRole('textbox', { name: 'Message to Compare' })).toHaveValue('Keep it short');
        expect(within(dialog()).getByRole('alert')).toHaveTextContent('The message was not sent');
    });

    it('holds a Retry sent, so the details opened again say Retrying…, until steerError', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();

        function Host({ error }: { error: string | null }) {
            return <RunCrew run={crewRun(T0)} now={T0} onSteer={onSteer} steerError={error} />;
        }

        const { rerender } = render(<Host error={null} />);

        await user.click(part('chart', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: 'Retry Chart' }));

        expect(onSteer).toHaveBeenCalledWith(expect.objectContaining({ id: 'chart' }), { type: 'retry' });
        expect(item('Chart')).toHaveFocus();

        await user.click(part('chart', 'name'));
        expect(within(dialog()).getByRole('button', { name: 'Retrying Chart…' })).toHaveAttribute('aria-disabled', 'true');

        await user.keyboard('{Escape}');
        rerender(<Host error="Busy" />);
        expect(item('Chart').querySelector(':scope > div [data-part="not-taken"]')).toHaveTextContent('Retry was not taken');
        await user.click(part('chart', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: 'Retry Chart' }));

        expect(onSteer).toHaveBeenCalledTimes(2);
    });

    it('shows the host’s message over the crew when nothing was sent, or its card is not drawn', () => {
        render(<RunCrew run={crewRun(T0)} now={T0} onAnswer={vi.fn()} answerError="Signed out" />);

        const over = document.querySelector<HTMLElement>('[data-slot="run-crew"] > [data-part="not-taken"]')!;

        expect(over).toHaveTextContent('The answer was not taken');
        expect(over).toHaveTextContent('Signed out');
    });

    it('counts a pointer’s click on an answer only once it has stood half a second', () => {
        const onAnswer = vi.fn();
        let ms = 10_000;

        vi.mocked(clickClock.now).mockImplementation(() => ms);

        render(<RunCrew run={crewRun(T0)} now={T0} onAnswer={onAnswer} />);
        fireEvent.click(part('review', 'name'));

        const approve = within(dialog()).getByRole('button', { name: 'Approve' });

        ms += SETTLE_MS - 100;
        fireEvent.pointerDown(approve);
        fireEvent.click(approve, { detail: 1 });
        expect(onAnswer).not.toHaveBeenCalled();

        ms += 200;
        fireEvent.pointerDown(approve);
        fireEvent.click(approve, { detail: 1 });
        expect(onAnswer).toHaveBeenCalledTimes(1);
    });

    it('tells a screen reader what was sent, gathered within a second', async () => {
        const user = userEvent.setup();

        render(<RunCrew run={crewRun(T0)} now={T0} onSteer={vi.fn()} />);

        await user.click(part('compare', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: 'Stop Compare' }));
        await user.click(part('chart', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: 'Retry Chart' }));

        expect(announcer()).toBeEmptyDOMElement();

        await act(() => new Promise((resolve) => setTimeout(resolve, TELL_MS + 50)));

        expect(announcer()).toHaveTextContent('Stop sent to Compare. Retry sent to Chart.');
    });
});

describe('RunCrew handoffs', () => {
    const handed = (run: RunNode, id: string, handoff: RunNode['handoff']): RunNode => ({
        ...run,
        children: run.children!.map((child) => (child.id === id ? { ...child, handoff } : child)),
    });

    it('lights the lines from the giver to a member handed new work, and its card, but nothing of the first data', () => {
        vi.useFakeTimers();

        const first = crewRun(T0);
        const { rerender } = render(<RunCrew run={first} now={T0} />);

        expect(document.querySelectorAll('[data-lit]')).toHaveLength(0);

        rerender(<RunCrew run={handed(first, 'publish', { id: 'h-new', from: 'compare', text: 'Three plans', at: at(0) })} now={T0} />);

        expect(card('publish')).toHaveAttribute('data-lit', 'true');
        expect(card('publish').querySelector('[data-part="lit"]')).toHaveClass('[box-shadow:inset_0_0_0_2px_var(--color-info-line)]');
        // Between members of one lead, the light runs along their bar and does not climb to the lead.
        expect(document.querySelector('[data-node-id="compare"] > [data-part="drop"]')).toHaveAttribute('data-lit', 'true');
        expect(document.querySelector('[data-node-id="publish"] > [data-part="drop"]')).toHaveAttribute('data-lit', 'true');
        expect(document.querySelector('[data-node-id="lead"] > [data-part="branches"] > [data-part="bus-lit"]')).toHaveAttribute('data-from', '1');
        expect(document.querySelector('[data-node-id="lead"] > [data-part="branches"] > [data-part="bus-lit"]')).toHaveAttribute('data-to', '4');
        expect(document.querySelector('[data-node-id="lead"] > [data-part="stub"]')).not.toHaveAttribute('data-lit');
        expect(card('lead')).not.toHaveAttribute('data-lit');

        act(() => vi.advanceTimersByTime(3_000));

        expect(document.querySelectorAll('[data-lit]')).toHaveLength(0);
    });

    it('lights the way down from a lead to a member two levels under it, through the card between', () => {
        const first = teamsCrew(T0);
        const { rerender } = render(<RunCrew run={first} now={T0} />);
        const docs = first.children![0];
        const next = {
            ...first,
            children: [{ ...docs, children: docs.children!.map((child) => (child.id === 'faq' ? { ...child, handoff: { id: 'h-x', from: 'lead', text: 'Add questions' } } : child)) }, first.children![1]],
        };

        rerender(<RunCrew run={next} now={T0} />);

        expect(document.querySelector('[data-node-id="lead"] > [data-part="stub"]')).toHaveAttribute('data-lit', 'true');
        expect(document.querySelector('[data-node-id="docs"] > [data-part="drop"]')).toHaveAttribute('data-lit', 'true');
        expect(document.querySelector('[data-node-id="docs"] > [data-part="stub"]')).toHaveAttribute('data-lit', 'true');
        expect(document.querySelector('[data-node-id="faq"] > [data-part="drop"]')).toHaveAttribute('data-lit', 'true');
        expect(card('faq')).toHaveAttribute('data-lit', 'true');
    });

    it('tells a screen reader of handoffs gathered for a second, three at most, and how many more', () => {
        vi.useFakeTimers();

        const first = crewRun(T0);
        const { rerender } = render(<RunCrew run={first} now={T0} />);
        const next = {
            ...first,
            children: first.children!.map((child, i) => ({ ...child, handoff: { id: `new-${i}`, from: 'lead', text: `Task ${i}`, at: at(i) } })),
        };

        rerender(<RunCrew run={next} now={T0} />);
        expect(announcer()).toBeEmptyDOMElement();

        act(() => vi.advanceTimersByTime(TELL_MS));

        expect(announcer()).toHaveTextContent(
            'Handoff from Lead to Research: Task 0. Handoff from Lead to Compare: Task 1. Handoff from Lead to Review: Task 2. And 2 more.',
        );
    });

    it('tells nothing of the first data, nor of a crew drawn empty that fills, nor of another run', () => {
        vi.useFakeTimers();

        const { rerender } = render(<RunCrew run={node('lead', 'running')} now={T0} />);

        rerender(<RunCrew run={crewRun(T0)} now={T0} />);
        act(() => vi.advanceTimersByTime(TELL_MS * 2));
        expect(announcer()).toBeEmptyDOMElement();
        expect(document.querySelectorAll('[data-lit]')).toHaveLength(0);

        rerender(<RunCrew run={{ ...teamsCrew(T0), id: 'other' }} now={T0} />);
        act(() => vi.advanceTimersByTime(TELL_MS * 2));
        expect(announcer()).toBeEmptyDOMElement();
    });

    it('tells a screen reader when a count changes after the first data', () => {
        vi.useFakeTimers();

        const first = crewRun(T0);
        const { rerender } = render(<RunCrew run={first} now={T0} />);

        rerender(<RunCrew run={{ ...first, children: first.children!.map((child) => (child.id === 'compare' ? { ...child, status: 'failed' as const } : child)) }} now={T0} />);
        act(() => vi.advanceTimersByTime(TELL_MS));

        expect(announcer()).toHaveTextContent('Now 1 running, 1 needs you, 2 failed.');
    });
});

describe('RunCrew keyboard', () => {
    it('is one Tab stop, and walks the cards with the arrows, Home and End', async () => {
        const user = userEvent.setup();

        render(
            <>
                <button type="button">Before</button>
                <RunCrew run={crewRun(T0)} now={T0} />
            </>,
        );

        await user.click(screen.getByRole('button', { name: 'Before' }));
        await user.tab();
        expect(item('Lead')).toHaveFocus();
        expect(screen.getAllByRole('treeitem').filter((element) => element.tabIndex === 0)).toHaveLength(1);

        await user.keyboard('{ArrowDown}');
        expect(item('Research')).toHaveFocus();
        await user.keyboard('{ArrowDown}');
        expect(item('Fetch')).toHaveFocus();
        await user.keyboard('{ArrowLeft}');
        expect(item('Research')).toHaveFocus();
        await user.keyboard('{ArrowRight}');
        expect(item('Fetch')).toHaveFocus();
        await user.keyboard('{End}');
        expect(item('Publish')).toHaveFocus();
        await user.keyboard('{ArrowUp}');
        expect(item('Chart')).toHaveFocus();
        await user.keyboard('{Home}');
        expect(item('Lead')).toHaveFocus();

        await user.keyboard('{End}');
        await user.tab({ shift: true });
        await user.tab();
        expect(item('Publish')).toHaveFocus();
    });

    it('outlines a focused card 4px out, apart from the selection', () => {
        render(<RunCrew run={crewRun(T0)} now={T0} selectedId="compare" />);

        expect(item('Compare')).toHaveClass('[&:focus-visible>[data-slot=crew-card]]:outline-solid', '[&:focus-visible>[data-slot=crew-card]]:outline-offset-4');
        expect(card('compare')).toHaveClass('outline-solid', '[outline-width:2px]', 'outline-primary');
        expect(item('Compare')).toHaveAttribute('aria-selected', 'true');
        expect(item('Chart')).toHaveAttribute('aria-selected', 'false');
        // The selected card is the Tab stop until another takes focus.
        expect(item('Compare')).toHaveAttribute('tabindex', '0');
    });

    it('marks the card last opened when the app does not hold the selection', async () => {
        const user = userEvent.setup();

        render(<RunCrew run={crewRun(T0)} now={T0} onSelect={vi.fn()} />);

        await user.click(part('chart', 'name'));
        await user.keyboard('{Escape}');

        expect(item('Chart')).toHaveAttribute('aria-selected', 'true');
        expect(item('Lead')).toHaveAttribute('aria-selected', 'false');
    });
});

describe('RunCrew budget', () => {
    it('draws at most 2,000 cards, breadth first, then the next on request, taking focus to the first of them', () => {
        vi.useFakeTimers();
        render(<RunCrew run={largeCrew(T0, 2_500)} now={T0} />);

        expect(document.querySelectorAll('[role="treeitem"]')).toHaveLength(2_000);
        expect(part('lead', 'more')).toHaveTextContent('501 more not drawn');
        expect(item('Lead')).toHaveAccessibleDescription('501 more not drawn');

        fireEvent.click(screen.getByRole('button', { name: 'Show 501 more of 501 not drawn' }));

        expect(document.querySelectorAll('[role="treeitem"]')).toHaveLength(2_501);
        expect(document.querySelector('[data-node-id="m2000"]')).toHaveFocus();
        expect(screen.queryByRole('button', { name: /^Show/ })).toBeNull();

        act(() => vi.advanceTimersByTime(TELL_MS));
        expect(announcer()).toHaveTextContent('501 more drawn.');
    });

    it('draws 64 levels at most, the deepest counting what is nested under it', () => {
        let chain: RunNode = node('n79', 'done');

        for (let i = 78; i >= 0; i -= 1) {
            chain = node(`n${i}`, 'done', { children: [chain] });
        }

        render(<RunCrew run={chain} />);

        expect(screen.getAllByRole('treeitem')).toHaveLength(64);
        expect(part('n63', 'more')).toHaveTextContent('16 more nested');
    });
});

describe('RunCrew data', () => {
    it('keeps the first member of an id, and warns once in development, naming the ids', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const run = node('lead', 'running', { children: [node('a', 'done'), node('a', 'failed', { children: [node('b', 'done')] }), node('c\u202e', 'done'), node('c\u202e', 'done')] });
        const { rerender } = render(<RunCrew run={run} />);

        expect(membersOf('lead')).toEqual(['a', 'c\u202e']);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toContain('RunCrew: "a", "c\\u{202E}" are ids of more than one member.');

        rerender(<RunCrew run={{ ...run }} />);
        expect(warn).toHaveBeenCalledTimes(1);
    });

    it('draws what is not text as text when it is a number, and leaves out the rest and members that are not objects with an id', () => {
        const run = node('lead', 'running', {
            children: [
                null as unknown as RunNode,
                'x' as unknown as RunNode,
                { name: 'no id' } as unknown as RunNode,
                {
                    id: 'a',
                    name: 42 as unknown as string,
                    status: 'running',
                    caption: { text: 'model' } as unknown as string,
                    activity: 7 as unknown as string,
                    context: { used: Number.NaN, limit: 10 },
                    tools: ['read', null, 3, 'read'] as unknown as string[],
                    handoff: 'from lead' as unknown as RunNode['handoff'],
                },
            ],
        });

        render(<RunCrew run={run} />);

        expect(membersOf('lead')).toEqual(['a']);
        expect(item('42')).toBeInTheDocument();
        expect(part('a', 'caption')).toBeEmptyDOMElement();
        expect(part('a', 'activity')).toHaveTextContent('7');
        expect(within(card('a')).queryByRole('meter')).toBeNull();
        expect(within(part('a', 'tools')).getAllByRole('listitem').map((tool) => tool.textContent)).toEqual(['read', '3', 'read']);
        expect(part('a', 'handoff')).toBeEmptyDOMElement();
    });

    it('draws a status it does not know plainly, under its own name', () => {
        render(<RunCrew run={node('lead', 'running', { children: [node('a', 'paused' as RunStatus), node('b', '__proto__' as RunStatus)] })} />);

        expect(item('a')).toHaveAccessibleName('a, paused');
        expect(item('b')).toHaveAccessibleName('b, __proto__');
    });

    it('isolates the host’s text where it is shown, keeps the controls out of names and titles, and sets it apart in a title', () => {
        const name = 'Review \u202eweiver';

        render(
            <RunCrew
                run={node('lead', 'running', { children: [node('a', 'running', { name, tools: ['\u202eloot'], handoff: { from: 'lead', text: 'Go \u2067now' } })] })}
            />,
        );

        const tree = screen.getByRole('tree');

        expect(screen.getByRole('treeitem', { name: 'Review weiver, Running' })).toBeInTheDocument();
        expect(part('a', 'name')).toHaveAttribute('title', 'Review weiver');
        expect(part('a', 'name').querySelector('[dir="auto"]')).toHaveTextContent(name);
        expect(part('a', 'handoff')).toHaveAttribute('title', '\u2068lead\u2069: \u2068Go now\u2069');
        expect(part('a', 'tools')).toHaveAttribute('title', '\u2068loot\u2069');
        // No accessible name holds an isolate.
        expect([...tree.querySelectorAll('[aria-label]')].map((element) => element.getAttribute('aria-label')).filter((label) => /[\u2066-\u2069\u202a-\u202e]/.test(label!))).toEqual([]);
    });

    it('draws another run afresh: its details closed and nothing selected', async () => {
        const user = userEvent.setup();

        function Host() {
            const [run, setRun] = useState(crewRun(T0));

            return (
                <>
                    <button type="button" onClick={() => setRun({ ...teamsCrew(T0), id: 'other' })}>
                        Swap
                    </button>
                    <RunCrew run={run} now={T0} onSelect={vi.fn()} />
                </>
            );
        }

        render(<Host />);

        await user.click(part('compare', 'name'));
        await user.keyboard('{Escape}');
        expect(item('Compare')).toHaveAttribute('aria-selected', 'true');

        await user.click(screen.getByRole('button', { name: 'Swap' }));

        expect(screen.getAllByRole('treeitem').filter((element) => element.getAttribute('aria-selected') === 'true')).toEqual([]);
        expect(screen.queryByRole('dialog')).toBeNull();
    });
});

describe('RunCrew in a shadow root', () => {
    it('gives every border and outline a style of its own, and opens its details inside the root', async () => {
        const user = userEvent.setup();
        const { shadow, mount, host } = inShadow();

        try {
            render(<RunCrew run={crewRun(T0)} now={T0} selectedId="research" onAnswer={vi.fn()} onSteer={vi.fn()} />, { container: mount });

            const cardIn = (id: string) => shadow.querySelector<HTMLElement>(`[data-node-id="${id}"] > [data-slot="crew-card"]`)!;

            expect(cardIn('compare')).toHaveClass('border-solid');
            expect(cardIn('research')).toHaveClass('outline-solid', '[outline-width:2px]', 'outline-primary');
            // Solid, or dashed into a muted member: a style of its own either way.
            expect(
                [...shadow.querySelectorAll('[data-part="drop"], [data-part="stub"], [data-part="bus-left"], [data-part="bus-right"]')].filter(
                    (line) => !line.classList.contains('border-solid') && !line.classList.contains('border-dashed'),
                ),
            ).toEqual([]);

            await user.click(cardIn('review').querySelector<HTMLElement>('[data-part="name"]')!);

            const details = shadow.querySelector<HTMLElement>('[role="dialog"]')!;

            expect(details).not.toBeNull();
            expect(details).toHaveClass('border-solid');
            expect(within(details).getByRole('button', { name: 'Reject' })).toHaveClass('border-solid');
            expect(within(details).getByRole('button', { name: 'Message' })).toHaveClass('border-solid');
        } finally {
            host.remove();
        }
    });
});

describe('RunCrew Retry across an empty reload', () => {
    /* review #38 M2 */
    it('holds a Retry sent while the host passes the lead with no members for a moment, then the same crew', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();
        const run = crewRun(T0);
        const { rerender } = render(<RunCrew run={run} now={T0} onSteer={onSteer} />);

        await user.click(part('chart', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: 'Retry Chart' }));
        // The host reloads: the lead comes with no members, then the same crew, Chart still failed.
        rerender(<RunCrew run={{ ...run, children: [] }} now={T0} onSteer={onSteer} />);
        rerender(<RunCrew run={{ ...run }} now={T0} onSteer={onSteer} />);

        await user.click(part('chart', 'name'));

        const retry = within(dialog()).getByRole('button', { name: /^Retr/ });

        expect(retry).toHaveAccessibleName('Retrying Chart…');
        await user.click(retry);
        expect(onSteer).toHaveBeenCalledTimes(1);
    });

    it('holds an answer sent across the same reload', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();
        const run = crewRun(T0);
        const { rerender } = render(<RunCrew run={run} now={T0} onAnswer={onAnswer} />);

        await user.click(part('review', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: 'Approve' }));
        rerender(<RunCrew run={{ ...run, children: [] }} now={T0} onAnswer={onAnswer} />);
        rerender(<RunCrew run={{ ...run }} now={T0} onAnswer={onAnswer} />);

        await user.click(part('review', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: /^Reject/ }));
        expect(onAnswer).toHaveBeenCalledTimes(1);
    });

    it('takes a Retry again once the member ran and failed again', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();
        const run = crewRun(T0);
        const { rerender } = render(<RunCrew run={run} now={T0} onSteer={onSteer} />);

        await user.click(part('chart', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: 'Retry Chart' }));
        rerender(<RunCrew run={withMember(run, 'chart', { status: 'running', end: undefined })} now={T0} onSteer={onSteer} />);
        rerender(<RunCrew run={{ ...run }} now={T0} onSteer={onSteer} />);

        await user.click(part('chart', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: 'Retry Chart' }));
        expect(onSteer).toHaveBeenCalledTimes(2);
    });
});

describe('RunCrew answers to a member that asks again', () => {
    /* review #38 M1 */
    it('takes an answer again once the member has run and asks again, on the same visit and attempt', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();
        const run = crewRun(T0);
        const { rerender } = render(<RunCrew run={run} now={T0} onAnswer={onAnswer} />);

        await user.click(part('review', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: 'Approve' }));
        // The host takes the answer: Review runs, then asks a person again, on the same visit and attempt.
        rerender(<RunCrew run={withMember(run, 'review', { status: 'running', reason: undefined })} now={T0} onAnswer={onAnswer} />);
        rerender(<RunCrew run={withMember(run, 'review', { reason: 'Publish the brief now?' })} now={T0} onAnswer={onAnswer} />);

        await user.click(part('review', 'name'));

        const approve = within(dialog()).getByRole('button', { name: /^Approv/ });

        expect(approve).not.toHaveAttribute('aria-disabled');
        await user.click(approve);
        expect(onAnswer).toHaveBeenCalledTimes(2);
    });

    it('takes an answer to a new question that comes with no status between', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();
        const run = crewRun(T0);
        const { rerender } = render(<RunCrew run={run} now={T0} onAnswer={onAnswer} />);

        await user.click(part('review', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: 'Approve' }));
        rerender(<RunCrew run={withMember(run, 'review', { reason: 'Publish the brief now?' })} now={T0} onAnswer={onAnswer} />);

        await user.click(part('review', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: /^Approv/ }));
        expect(onAnswer).toHaveBeenCalledTimes(2);
    });

    it('still holds the answer while the same question waits, the host passing the same data again', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();
        const run = crewRun(T0);
        const { rerender } = render(<RunCrew run={run} now={T0} onAnswer={onAnswer} />);

        await user.click(part('review', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: 'Approve' }));
        rerender(<RunCrew run={withMember(run, 'review', {})} now={T0} onAnswer={onAnswer} />);

        await user.click(part('review', 'name'));
        await user.click(within(dialog()).getByRole('button', { name: /^Reject/ }));
        expect(onAnswer).toHaveBeenCalledTimes(1);
    });
});

describe('RunCrew details as a modal, in the page and in a shadow root', () => {
    /** The crew drawn in the page or in a shadow root, with Review's details open. */
    async function opened(where: 'light' | 'shadow') {
        const user = userEvent.setup();
        const shadowed = where === 'shadow' ? inShadow() : null;
        const root: Document | ShadowRoot = shadowed?.shadow ?? document;

        render(<RunCrew run={crewRun(T0)} now={T0} onAnswer={vi.fn()} onSteer={vi.fn()} />, shadowed ? { container: shadowed.mount } : undefined);
        await user.click(root.querySelector<HTMLElement>('[data-node-id="review"] > [data-slot="crew-card"] [data-part="name"]')!);

        const details = root.querySelector<HTMLElement>('[role="dialog"]')!;

        return { root, details, frame: root.querySelector('[data-slot="run-crew"]')!, done: () => shadowed?.host.remove() };
    }

    /* review #38 M3 */
    it.each(['light', 'shadow'] as const)('keeps Tab in the details (%s DOM): Tab on Close, the last, goes round to Approve, the first, and Shift+Tab back', async (where) => {
        const { root, details, done } = await opened(where);

        try {
            const close = within(details).getByRole('button', { name: 'Close' });
            const approve = within(details).getByRole('button', { name: 'Approve' });

            close.focus();
            fireEvent.keyDown(close, { key: 'Tab' });
            expect(root.activeElement).toBe(approve);

            fireEvent.keyDown(approve, { key: 'Tab', shiftKey: true });
            expect(root.activeElement).toBe(close);
        } finally {
            done();
        }
    });

    it.each(['light', 'shadow'] as const)('hides the crew behind the details from assistive technology, and keeps its live region (%s DOM)', async (where) => {
        const { frame, root, done } = await opened(where);

        try {
            expect(hiddenFromAssistiveTech(frame.querySelector('[role="tree"]'))).toBe(true);
            expect(hiddenFromAssistiveTech(root.querySelector('[data-slot="run-crew-announcer"]'))).toBe(false);
        } finally {
            done();
        }
    });

    it('gives back what it hid in a shadow root once the details close', async () => {
        const { frame, details, done } = await opened('shadow');

        try {
            fireEvent.keyDown(details, { key: 'Escape' });

            expect(hiddenFromAssistiveTech(frame.querySelector('[role="tree"]'))).toBe(false);
        } finally {
            done();
        }
    });
});

describe('RunCrew announcements across a reload, and the same words again', () => {
    /* review #38 L1 */
    it('tells nothing when the host passes the lead with no members for a moment, then the same crew', () => {
        vi.useFakeTimers();

        const run = crewRun(T0);
        const { rerender } = render(<RunCrew run={run} now={T0} />);

        rerender(<RunCrew run={{ ...run, children: [] }} now={T0} />);
        rerender(<RunCrew run={{ ...run }} now={T0} />);
        act(() => vi.advanceTimersByTime(TELL_MS * 2));

        expect(announcer()).toBeEmptyDOMElement();
    });

    it('tells nothing while the lead stands alone in a slow reload, nor when the same members come back', () => {
        vi.useFakeTimers();

        const run = crewRun(T0);
        const { rerender } = render(<RunCrew run={run} now={T0} />);

        rerender(<RunCrew run={{ ...run, children: [] }} now={T0} />);
        act(() => vi.advanceTimersByTime(TELL_MS * 2));
        rerender(<RunCrew run={{ ...run }} now={T0} />);
        act(() => vi.advanceTimersByTime(TELL_MS * 2));

        expect(announcer()).toBeEmptyDOMElement();
    });

    it('tells a count that changed across the empty reload', () => {
        vi.useFakeTimers();

        const run = crewRun(T0);
        const { rerender } = render(<RunCrew run={run} now={T0} />);

        rerender(<RunCrew run={{ ...run, children: [] }} now={T0} />);
        rerender(<RunCrew run={withMember(run, 'compare', { status: 'failed' })} now={T0} />);
        act(() => vi.advanceTimersByTime(TELL_MS * 2));

        expect(announcer()).toHaveTextContent('Now 1 running, 1 needs you, 2 failed.');
    });

    /* review #38 L2 */
    it('tells the same words again, as a second message sent to the same member, changing the region by a no-break space', async () => {
        const user = userEvent.setup();

        render(<RunCrew run={crewRun(T0)} now={T0} onSteer={vi.fn()} />);

        const send = async () => {
            await user.click(part('compare', 'name'));
            await user.click(within(dialog()).getByRole('button', { name: 'Message' }));
            await user.type(within(dialog()).getByRole('textbox'), 'Keep it short{Enter}');
            await act(() => new Promise((resolve) => setTimeout(resolve, TELL_MS + 50)));
        };

        await send();
        expect(announcer()).toHaveTextContent('Message sent to Compare.');

        const changes: MutationRecord[] = [];
        const observer = new MutationObserver((records) => changes.push(...records));

        observer.observe(announcer(), { childList: true, characterData: true, subtree: true });
        await send();
        observer.disconnect();

        expect(changes.length).toBeGreaterThan(0);
        expect(announcer().textContent).toBe('Message sent to Compare. ');
    });
});

describe('RunCrew on a run that is not there', () => {
    /* review #38 L3 */
    it('draws a run passed as null (JSON while it loads) as no members, and does not throw', () => {
        expect(() => render(<RunCrew run={null as unknown as RunNode} />)).not.toThrow();
        expect(screen.getByText('No members yet.')).toBeInTheDocument();
    });

    it('draws a run with no id as no members', () => {
        render(<RunCrew run={{} as RunNode} />);

        expect(screen.getByText('No members yet.')).toBeInTheDocument();
    });
});
