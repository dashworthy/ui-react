import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clickClock, SETTLE_MS } from '../../lib/runs/settled-click';
import { inShadow } from '../../test-shadow';
import type { RunLane, RunPart, RunStatus } from '../../lib/runs/types';
import { RunLanes } from './lanes';
import { crewLanes, longNameLanes, projectLanes } from './lanes-fixtures';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const at = (seconds: number) => new Date(T0 + seconds * SECOND).toISOString();

const block = (id: string, status: RunStatus, start?: number, end?: number, extra: Partial<RunPart> = {}): RunPart => ({
    id,
    name: id,
    status,
    start: start === undefined ? undefined : at(start),
    end: end === undefined ? undefined : at(end),
    ...extra,
});

const lane = (id: string, ...blocks: RunPart[]): RunLane => ({ id, name: id, blocks });

/** The lane named `name`. */
const laneOf = (name: string) => screen.getByRole('group', { name });

/** The block whose id is `id`. */
const blockOf = (id: string) => document.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`)!;

/*
 | Where a block sits, in percent of the window: from its own style, or,
 | where the lanes place blocks by time through CSS variables (so a tick
 | changes only the body's), from the block's and the body's variables.
 */
const placeOf = (id: string) => {
    const element = blockOf(id);

    if (element.style.left.endsWith('%')) {
        return { left: Number.parseFloat(element.style.left), width: Number.parseFloat(element.style.width) };
    }

    const body = element.closest<HTMLElement>('[data-slot="run-lanes-body"]')!;
    const read = (from: HTMLElement, name: string) => Number(from.style.getPropertyValue(name));
    const [from, span] = [read(body, '--lanes-from'), read(body, '--lanes-span')];
    const [start, end] = [Math.max(read(element, '--block-start'), from), Math.min(read(element, '--block-end'), from + span)];

    return { left: ((start - from) / span) * 100, width: ((end - start) / span) * 100 };
};

/** The decision shown under the waiting block whose id is `id`. */
const decisionOf = (id: string) => document.querySelector<HTMLElement>(`[data-decision-for="${CSS.escape(id)}"]`)!;

/** The ids of a lane's blocks, in order. */
const blockIds = (name: string) =>
    within(laneOf(name))
        .getAllByRole('listitem')
        .map((item) => item.dataset.blockId);

/*
 | A pointer's click on Approve or Reject counts only half a second after
 | the button appeared or moved. The guard's clock moves on a second each
 | time it is read, so the clicks here count; a test of the guard sets it
 | itself.
 */
beforeEach(() => {
    let ms = 0;

    vi.spyOn(clickClock, 'now').mockImplementation(() => (ms += 1_000));
});

afterEach(() => {
    vi.useRealTimers();
});

describe('RunLanes layout', () => {
    it('draws a labelled group per lane, its blocks in a list in order', () => {
        render(<RunLanes lanes={crewLanes(T0)} now={T0} timeZone="UTC" />);

        expect(screen.getByRole('group', { name: 'Lanes' })).toBeInTheDocument();
        expect(blockIds('Planner')).toEqual(['plan']);
        expect(blockIds('Writer')).toEqual(['draft', 'fix']);
        expect(blockIds('Checker')).toEqual(['check-links', 'recheck']);
        expect(blockIds('Reviewer')).toEqual(['sign-off']);
        expect(laneOf('Writer').querySelector('[data-part="lane-caption"]')).toHaveTextContent('sonnet');
        expect(laneOf('Writer')).toHaveAccessibleDescription('sonnet');
    });

    it('takes the app’s name for the lanes', () => {
        render(<RunLanes lanes={crewLanes(T0)} now={T0} label="Release crew" />);

        expect(screen.getByRole('group', { name: 'Release crew' })).toBeInTheDocument();
    });

    /*
     | A block sits by its time: its left edge at its start and its width its
     | length, each a share of the window shown.
     */
    it('places each block by its share of the window', () => {
        const lanes = [lane('a', block('x', 'done', 0, 25), block('y', 'done', 50, 100))];

        render(<RunLanes lanes={lanes} now={T0 + 200 * SECOND} />);

        expect(placeOf('x').left).toBeCloseTo(0);
        expect(placeOf('x').width).toBeCloseTo(25);
        expect(placeOf('y').left).toBeCloseTo(50);
        expect(placeOf('y').width).toBeCloseTo(50);
    });

    it('marks each block with its status, in colour and with its icon', () => {
        render(<RunLanes lanes={crewLanes(T0)} now={T0} />);

        expect(blockOf('check-links')).toHaveAttribute('data-status', 'failed');
        expect(blockOf('check-links').querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
        expect(blockOf('sign-off')).toHaveAttribute('data-status', 'needs-person');
    });

    it('cuts a long lane or block name and gives it whole in a tooltip', () => {
        render(<RunLanes lanes={longNameLanes(T0)} now={T0} />);

        const name = 'A worker with a very long name that does not fit its column';
        const laneName = laneOf(name).querySelector('[data-part="lane-name"]');

        expect(laneName).toHaveClass('truncate');
        expect(laneName).toHaveAttribute('title', name);
        expect(blockOf('long/1').querySelector('[data-part="name"]')).toHaveClass('truncate');
    });

    it('says when there are no lanes, and when a lane has nothing yet', () => {
        const { rerender } = render(<RunLanes lanes={[]} now={T0} />);

        expect(screen.getByText('No lanes yet.')).toBeInTheDocument();

        rerender(<RunLanes lanes={[lane('idle')]} now={T0} />);

        expect(within(laneOf('idle')).getByText('Nothing yet.')).toBeInTheDocument();
    });
});

describe('RunLanes text alternative', () => {
    /*
     | Each block says, in words, what its colour and place say: its status,
     | when it started and ended (or that it is still going), and how long
     | it took.
     */
    it('names each block’s status, start, end and length', () => {
        render(<RunLanes lanes={[lane('a', block('x', 'done', 0, 90), block('y', 'running', 90))]} now={T0 + 120 * SECOND} timeZone="UTC" />);

        expect(blockOf('x')).toHaveTextContent('x. Done. From 2:00:00 PM to 2:01:30 PM, 1m 30s.');
        expect(blockOf('y')).toHaveTextContent('y. Running. From 2:01:30 PM, still going, 30s.');
    });

    it('says a block’s visit and attempt from the second, and its activity', () => {
        render(
            <RunLanes
                lanes={[lane('a', block('x', 'done', 0, 10, { visit: 2, attempt: 3, activity: 'Wrote 6 sections' }))]}
                now={T0}
                timeZone="UTC"
            />,
        );

        expect(blockOf('x')).toHaveTextContent('Visit 2, attempt 3. Wrote 6 sections.');
    });

    it('dates a block’s start and end when they fall on different days', () => {
        // 11 PM on Dec 21 to 1 AM on Dec 22, in UTC.
        render(<RunLanes lanes={[lane('a', block('x', 'done', -15 * 3_600, -13 * 3_600))]} now={T0} timeZone="UTC" />);

        expect(blockOf('x')).toHaveTextContent('x. Done. From Dec 21, 11:00:00 PM to Dec 22, 1:00:00 AM, 2h 00m.');
    });

    /* A newer server's status, or a host's typo: drawn plainly, by its own name, as the run tree draws one. */
    it('draws a block in a status it does not know plainly, and says its own name', () => {
        render(<RunLanes lanes={[lane('a', block('x', 'paused' as RunStatus, 0, 60), block('y', '__proto__' as RunStatus, 60, 90))]} now={T0} />);

        expect(blockOf('x').className).toContain('bg-card');
        expect(blockOf('x').className).toContain('border-l-border');
        expect(blockOf('x')).toHaveTextContent('x. paused. From');
        expect(blockOf('y').className).toContain('bg-card');
        expect(blockOf('y')).toHaveTextContent('y. __proto__. From');
    });

    it('says a block with no end that is not live has no known end', () => {
        render(<RunLanes lanes={[lane('a', block('x', 'failed', 0))]} now={T0 + MINUTE} timeZone="UTC" />);

        expect(blockOf('x')).toHaveTextContent('x. Failed. From 2:00:00 PM, end not known.');
    });

    it('says what a waiting block asks, and why a failed one failed', () => {
        render(<RunLanes lanes={crewLanes(T0)} now={T0} />);

        expect(blockOf('sign-off')).toHaveTextContent('Asks: Publish the release notes for 4.2?');
        expect(blockOf('check-links')).toHaveTextContent('Why: 3 links answered 404');
    });

    /*
     | The arrow between two lanes is drawn for sighted people; in words,
     | the block given the work says who gave it, from which lane.
     */
    it('says in words who handed a block its work, and from which lane', () => {
        render(<RunLanes lanes={crewLanes(T0)} now={T0} />);

        expect(blockOf('draft')).toHaveTextContent('Handed work by Plan the notes, in Planner: An outline of 6 sections.');
        expect(blockOf('fix')).toHaveTextContent('Handed work by check-links, in Checker: 3 links answered 404.');
    });

    it('leaves out the lane of a giver in the same lane, and the giver of a handoff from outside', () => {
        const lanes = [
            lane(
                'a',
                block('x', 'done', 0, 10),
                block('y', 'done', 10, 20, { handoff: { from: 'x', text: 'notes' } }),
                block('z', 'done', 20, 30, { handoff: { from: 'elsewhere', text: 'a brief' } }),
            ),
        ];

        render(<RunLanes lanes={lanes} now={T0} />);

        expect(blockOf('y')).toHaveTextContent('Handed work by x: notes.');
        expect(blockOf('z')).toHaveTextContent('Handed work: a brief.');
    });
});

describe('RunLanes window', () => {
    /*
     | A host may show the last half hour. A block that began before it shows
     | only its part inside it, marked as cut; one that ended before it is
     | not drawn, but is still in its lane's list, so a screen reader hears
     | the whole lane.
     */
    it('clips blocks to the window it is given, and keeps those outside it in the text', () => {
        render(<RunLanes lanes={projectLanes(T0)} now={T0} windowMs={30 * MINUTE} timeZone="UTC" />);

        const before = blockOf('run-81/1');
        const crossing = blockOf('run-81/2');

        expect(blockIds('Release notes for 4.2')).toEqual(['run-81/1', 'run-81/2', 'run-81/3', 'run-81/4']);
        expect(before).toHaveAttribute('data-outside', 'true');
        expect(before).toHaveClass('sr-only');
        expect(before).toHaveTextContent('Collect. Done. From 1:20:00 PM to 1:26:00 PM, 6m 00s. Before the time shown.');
        expect(crossing).toHaveAttribute('data-clipped', 'start');
        expect(placeOf('run-81/2').left).toBeCloseTo(0);
        expect(crossing).toHaveTextContent('Began before the time shown.');
    });

    it('lists a block not started without drawing it', () => {
        render(<RunLanes lanes={[lane('a', block('x', 'done', 0, 60), block('y', 'not-started'))]} now={T0} />);

        expect(blockOf('y')).toHaveAttribute('data-outside', 'true');
        expect(blockOf('y')).toHaveTextContent('y. Not started.');
    });

    it('draws a now line at the right edge while anything is live, and none once all has ended', () => {
        const { container, rerender } = render(<RunLanes lanes={projectLanes(T0)} now={T0} />);

        expect(container.querySelector('[data-part="now"]')).toBeInTheDocument();

        rerender(<RunLanes lanes={[lane('a', block('x', 'done', 0, 60))]} now={T0} />);

        expect(container.querySelector('[data-part="now"]')).not.toBeInTheDocument();
    });

    /*
     | While anything is live the right edge is now, labelled so, and a tick
     | too near it to read beside the label is left out.
     */
    it('writes the axis in round steps, in the zone given, with now at its right edge while live', () => {
        const { container } = render(
            <RunLanes lanes={projectLanes(T0)} now={T0} windowMs={30 * MINUTE} timeZone="UTC" />,
        );
        const axis = container.querySelector('[data-slot="run-lanes-axis"]')!;

        expect(axis).toHaveAttribute('aria-hidden', 'true');
        expect([...axis.querySelectorAll('[data-part="tick"]')].map((tick) => tick.textContent)).toEqual([
            '1:30 PM',
            '1:35 PM',
            '1:40 PM',
            '1:45 PM',
            '1:50 PM',
            '1:55 PM',
        ]);
        expect(axis.querySelector('[data-part="now-label"]')).toHaveTextContent('Now');
    });

    it('keeps the tick at the right edge once nothing is live', () => {
        const lanes = [lane('a', block('x', 'done', -30 * 60, 0))];
        const { container } = render(<RunLanes lanes={lanes} now={T0} timeZone="UTC" />);
        const ticks = [...container.querySelectorAll('[data-part="tick"]')].map((tick) => tick.textContent);

        expect(ticks.at(-1)).toBe('2:00 PM');
        expect(container.querySelector('[data-part="now-label"]')).not.toBeInTheDocument();
    });
});

describe('RunLanes live', () => {
    /*
     | Live blocks grow into now: the window ends at now and moves on with
     | the clock, so a block still running keeps reaching its right edge.
     */
    it('grows a live block into now as the clock ticks', () => {
        vi.useFakeTimers({ now: T0 + 60 * SECOND });

        const lanes = [lane('a', block('x', 'done', 0, 30), block('y', 'running', 30))];

        render(<RunLanes lanes={lanes} timeZone="UTC" />);

        expect(blockOf('y')).toHaveAttribute('data-live', 'true');
        expect(placeOf('y').width).toBeCloseTo(50);
        expect(blockOf('y')).toHaveTextContent('still going, 30s');

        act(() => {
            vi.advanceTimersByTime(60 * SECOND);
        });

        expect(placeOf('y').width).toBeCloseTo(75);
        expect(blockOf('y')).toHaveTextContent('still going, 1m 30s');
    });

    it('does not tick when nothing is live', () => {
        vi.useFakeTimers({ now: T0 + 60 * SECOND });

        render(<RunLanes lanes={[lane('a', block('x', 'done', 0, 30))]} />);
        act(() => {
            vi.advanceTimersByTime(5 * SECOND);
        });

        expect(vi.getTimerCount()).toBe(0);
    });

    /*
     | A screen reader hears the counts when they change, and a handoff when
     | it arrives, but not every second of a live block's time.
     */
    it('announces nothing as the clock ticks', () => {
        vi.useFakeTimers({ now: T0 });

        const { container } = render(<RunLanes lanes={projectLanes(T0)} />);
        const regions = () => [...container.querySelectorAll('[aria-live]')].map((region) => region.textContent);
        const before = regions();

        act(() => {
            vi.advanceTimersByTime(5 * SECOND);
        });

        expect(regions()).toEqual(before);
    });

    /*
     | A running block's icon spins where motion is welcome. Blocks do not
     | slide as the window moves on: a tick would set every block on the
     | page moving (code L4).
     */
    it('moves only where motion is welcome, and does not slide every block on a tick', () => {
        render(<RunLanes lanes={projectLanes(T0)} now={T0} />);

        const moving = (selector: string) =>
            [...document.querySelectorAll(selector)]
                .flatMap((element) => [...element.classList])
                .filter((name) => /(^|:)(transition|animate|duration)/.test(name));
        const classes = moving('[data-block-id], [data-block-id] *, [data-part="now"], [data-part="growing"]');

        expect(classes).toContain('motion-safe:animate-spin');
        expect(classes.filter((name) => !name.startsWith('motion-safe:'))).toEqual([]);
        expect(moving('[data-block-id]')).toEqual([]);
    });
});

describe('RunLanes summary', () => {
    it('counts the lanes and the blocks running, needing a person and failed', () => {
        const { container } = render(<RunLanes lanes={projectLanes(T0)} now={T0} />);
        const summary = container.querySelector('[data-slot="run-lanes-summary"]')!;

        expect(within(summary as HTMLElement).getByRole('status')).toHaveTextContent('4 lanes1 running1 needs you1 failed');
    });
});

describe('RunLanes handoffs', () => {
    it('draws a handoff from the block that gave it to the block given it, across lanes', () => {
        const { container } = render(<RunLanes lanes={crewLanes(T0)} now={T0} />);
        const handoffs = [...container.querySelectorAll('[data-slot="run-lanes-handoffs"] [data-part="handoff"]')];

        expect(container.querySelector('[data-slot="run-lanes-handoffs"]')).toHaveAttribute('aria-hidden', 'true');
        expect(handoffs.map((path) => `${path.getAttribute('data-from')}>${path.getAttribute('data-to')}`)).toEqual([
            'plan>draft',
            'check-links>fix',
            'draft>check-links',
            'fix>recheck',
            'recheck>sign-off',
        ]);
    });

    /* Ids are meant to be unique: a block whose id came earlier, in any lane, is the one a handoff names. */
    it('takes the first block of an id for the giver it names', () => {
        const lanes = [
            lane('a', block('x', 'done', 0, 30)),
            lane('b', block('x', 'done', 0, 30), block('y', 'done', 40, 60, { handoff: { from: 'x', text: 'notes' } })),
        ];

        render(<RunLanes lanes={lanes} now={T0} />);

        expect(blockOf('y')).toHaveTextContent('Handed work by x, in a: notes.');
    });

    /*
     | The lanes are read as one tree for the handoffs' light, and the tree
     | keeps the first node of each id: a block lights whatever its id, even
     | one a lane or the tree's root might have taken.
     */
    it.each(['lanes', 'lane:a', 'a'])('lights a block whose id is %s when it is handed work', (id) => {
        const handed = (handoff: RunPart['handoff']) => [lane('a', block('x', 'done', 0, 30), block(id, 'running', 30, undefined, { handoff }))];
        const { rerender } = render(<RunLanes lanes={handed(null)} now={T0} />);

        rerender(<RunLanes lanes={handed({ from: 'x', text: 'go' })} now={T0} />);

        expect(blockOf(id)).toHaveAttribute('data-lit', 'true');
    });

    it('draws no handoff from a giver it does not hold', () => {
        const lanes = [lane('a', block('z', 'done', 0, 30, { handoff: { from: 'elsewhere', text: 'a brief' } }))];
        const { container } = render(<RunLanes lanes={lanes} now={T0} />);

        expect(container.querySelectorAll('[data-part="handoff"]')).toHaveLength(0);
    });

    /*
     | Handoffs already there when the lanes are first drawn are history.
     | One that arrives later lights its line and its block for a moment, and
     | a screen reader hears who handed what to whom.
     */
    it('lights a handoff that arrives, and announces it', () => {
        vi.useFakeTimers({ now: T0 });

        const lanes = crewLanes(T0);
        const withoutSignOffHandoff = lanes.map((each) =>
            each.id === 'reviewer'
                ? { ...each, blocks: each.blocks.map((part) => ({ ...part, handoff: null })) }
                : each,
        );
        const { container, rerender } = render(<RunLanes lanes={withoutSignOffHandoff} now={T0} />);
        const announcer = container.querySelector('[data-slot="run-lanes-announcer"]')!;

        expect(container.querySelectorAll('[data-lit]')).toHaveLength(0);

        rerender(<RunLanes lanes={lanes} now={T0} />);

        expect(container.querySelector('[data-part="handoff"][data-to="sign-off"]')).toHaveAttribute('data-lit', 'true');
        expect(blockOf('sign-off')).toHaveAttribute('data-lit', 'true');

        act(() => {
            vi.advanceTimersByTime(1_100);
        });

        expect(announcer).toHaveTextContent('Handoff from check-links to Sign-off: Notes that pass every check.');

        act(() => {
            vi.advanceTimersByTime(2_000);
        });

        expect(container.querySelectorAll('[data-lit]')).toHaveLength(0);
    });

    /* An inset ring (a box-shadow of its own), so a selected block keeps its outline; the line pulses no fainter than 3:1. */
    it('lights a block with an inset ring that leaves a selected one its outline, and its line in the line colour', () => {
        const lanes = crewLanes(T0);
        const withoutSignOffHandoff = lanes.map((each) =>
            each.id === 'reviewer' ? { ...each, blocks: each.blocks.map((part) => ({ ...part, handoff: null })) } : each,
        );
        const { container, rerender } = render(<RunLanes lanes={withoutSignOffHandoff} now={T0} selectedId="sign-off" />);

        rerender(<RunLanes lanes={lanes} now={T0} selectedId="sign-off" />);

        const line = container.querySelector('[data-part="handoff"][data-to="sign-off"]')!;

        expect(blockOf('sign-off')).toHaveClass('[box-shadow:inset_0_0_0_2px_var(--color-info-line)]', 'outline-primary');
        expect(line.getAttribute('class')).toContain('stroke-info-line');
        expect(line.getAttribute('class')).toContain('motion-safe:animate-lit-pulse');
        expect(line.getAttribute('class')).not.toContain('animate-pulse ');
        expect(container.querySelector('[data-part="now"]')!.className).toContain('border-info-line');
    });

    it('reads out the first three that arrive together, each cut to 200 characters, and how many more', () => {
        const given = (handed: boolean) => [
            lane(
                'a',
                block('x', 'done', 0, 30),
                ...['p', 'q', 'r', 's', 't'].map((id, index) =>
                    block(id, 'running', 30 + index, undefined, {
                        handoff: handed ? { from: 'x', text: index === 0 ? 'y'.repeat(300) : `Part ${index}` } : null,
                    }),
                ),
            ),
        ];
        vi.useFakeTimers({ now: T0 });

        const { container, rerender } = render(<RunLanes lanes={given(false)} now={T0 + 60 * SECOND} />);

        rerender(<RunLanes lanes={given(true)} now={T0 + 60 * SECOND} />);
        act(() => {
            vi.advanceTimersByTime(1_100);
        });

        expect(container.querySelector('[data-slot="run-lanes-announcer"]')!.textContent).toBe(
            [`Handoff from x to p: ${'y'.repeat(178)}…`, 'Handoff from x to q: Part 1.', 'Handoff from x to r: Part 2.', 'And 2 more.'].join(
                ' ',
            ),
        );
    });
});

/*
 | Lane and block names, captions, what a block asks and its handoff's text
 | are the host's. A right-to-left override in one must not reorder the
 | words after it: each is isolated where it is shown, and left out of
 | titles, labels and what a screen reader hears.
 */
describe('RunLanes text from the data', () => {
    const RLO = '\u202E';
    const BIDI = /[\u202A-\u202E\u2066-\u2069]/;
    const isolated = (element: HTMLElement) =>
        element.getAttribute('dir') === 'auto' && element.className.includes('[unicode-bidi:isolate]');

    it('isolates each text where it is shown, and keeps bidirectional controls out of titles and labels', () => {
        const lanes: RunLane[] = [
            {
                id: 'a',
                name: `${RLO}Writer`,
                caption: `${RLO}sonnet`,
                blocks: [
                    block('x', 'done', 0, 30, { name: `${RLO}Draft` }),
                    block('y', 'needs-person', 30, undefined, {
                        name: `${RLO}Sign-off`,
                        reason: `${RLO}Publish?`,
                        handoff: { from: 'x', text: `${RLO}notes` },
                    }),
                ],
            },
        ];

        render(<RunLanes lanes={lanes} now={T0 + 60 * SECOND} onAnswer={vi.fn()} timeZone="UTC" />);

        const shown = [`${RLO}Writer`, `${RLO}sonnet`, `${RLO}Draft`, `${RLO}Publish?`];

        expect(shown.flatMap((text) => screen.getAllByText(text, { ignore: '[hidden], [hidden] *' })).every(isolated)).toBe(true);
        expect(screen.getAllByText(`${RLO}Sign-off`).every(isolated)).toBe(true);
        expect(screen.getByRole('group', { name: 'Writer' })).toHaveAccessibleDescription('sonnet');
        expect(screen.getByRole('button', { name: 'Approve Sign-off' })).toBeInTheDocument();

        const titles = [...document.querySelectorAll('[title]')].map((element) => element.getAttribute('title') ?? '');

        expect(titles).toEqual(expect.arrayContaining(['Writer', 'sonnet']));
        // A block's title sets the host's text apart with U+2068 and U+2069 (#26's isolates), and holds no other control.
        expect(titles.filter((title) => BIDI.test(title.replace(/[\u2068\u2069]/g, '')))).toEqual([]);
        expect(blockOf('y').querySelector('.sr-only')!.textContent).toBe(
            '. Needs you. From 2:00:30 PM, still going, 30s. Handed work by Draft: notes. Asks: Publish?',
        );
    });

    it('keeps bidirectional controls out of what a screen reader hears of an arrival', () => {
        const given = (handoff: RunPart['handoff']) => [lane('a', block('x', 'done', 0, 30), block('y', 'running', 30, undefined, { handoff }))];
        vi.useFakeTimers({ now: T0 });

        const { container, rerender } = render(<RunLanes lanes={given(null)} now={T0 + 60 * SECOND} />);

        rerender(<RunLanes lanes={given({ from: 'x', text: `${RLO}notes` })} now={T0 + 60 * SECOND} />);
        act(() => {
            vi.advanceTimersByTime(1_100);
        });

        expect(container.querySelector('[data-slot="run-lanes-announcer"]')!.textContent).toBe('Handoff from x to y: notes.');
    });
});

/* The focused block has an outline of its own, apart from a selected block's ring. */
describe('RunLanes focus', () => {
    it('outlines a focused block in the foreground’s colour, not a ring', () => {
        render(<RunLanes lanes={crewLanes(T0)} now={T0} selectedId="draft" />);

        const classes = blockOf('draft').className.split(' ');

        expect(classes).toEqual(
            expect.arrayContaining(['focus-visible:outline-2', 'focus-visible:outline-solid', 'focus-visible:outline-foreground', 'outline-primary']),
        );
        expect(classes.filter((name) => name.startsWith('focus-visible:ring'))).toEqual([]);
    });
});

describe('RunLanes decisions', () => {
    /*
     | A block waiting on a person carries its decision: what it asks shows
     | under it. Approve and Reject show only when the app passes onAnswer;
     | a host that does not answer gates passes none.
     */
    it('shows what a waiting block asks, with no answers, when the app passes no onAnswer', () => {
        render(<RunLanes lanes={crewLanes(T0)} now={T0} />);

        const decision = decisionOf('sign-off');

        expect(decision).toHaveTextContent('Sign-off asks: Publish the release notes for 4.2?');
        expect(within(decision).queryAllByRole('button')).toHaveLength(0);
    });

    it('answers a waiting block when the app passes onAnswer, and gives focus back to the block', async () => {
        const onAnswer = vi.fn();
        const lanes = crewLanes(T0);
        const { rerender } = render(<RunLanes lanes={lanes} now={T0} onAnswer={onAnswer} />);

        await userEvent.click(screen.getByRole('button', { name: 'Approve Sign-off' }));

        expect(onAnswer).toHaveBeenCalledWith(lanes[3].blocks[0], 'approve', lanes[3]);
        expect(blockOf('sign-off')).toHaveFocus();

        const answered = lanes.map((each) =>
            each.id === 'reviewer'
                ? { ...each, blocks: each.blocks.map((part) => ({ ...part, status: 'done' as const, end: at(0) })) }
                : each,
        );

        rerender(<RunLanes lanes={answered} now={T0} onAnswer={onAnswer} />);

        expect(screen.queryByRole('button', { name: 'Approve Sign-off' })).not.toBeInTheDocument();
    });

    it('shows no decision for a waiting block that asks nothing when the app cannot answer it', () => {
        render(<RunLanes lanes={[lane('a', block('gate', 'needs-person', 0))]} now={T0 + MINUTE} />);

        expect(document.querySelector('[data-decision-for="gate"]')).not.toBeInTheDocument();
    });

    it('shows Approve and Reject for a waiting block that asks nothing when the app can answer it', () => {
        render(<RunLanes lanes={[lane('a', block('gate', 'needs-person', 0))]} now={T0 + MINUTE} onAnswer={vi.fn()} />);

        expect(decisionOf('gate')).toHaveTextContent('gate asks: It does not say what it asks.');
        expect(screen.getByRole('button', { name: 'Approve gate' })).toBeInTheDocument();
    });
});

describe('RunLanes selection and keyboard', () => {
    it('selects a block by a click, and by Enter or Space, calling onSelect with it and its lane', async () => {
        const onSelect = vi.fn();
        const lanes = crewLanes(T0);

        render(<RunLanes lanes={lanes} now={T0} onSelect={onSelect} />);

        await userEvent.click(blockOf('draft'));

        expect(onSelect).toHaveBeenCalledWith(lanes[1].blocks[0], lanes[1]);
        expect(blockOf('draft')).toHaveAttribute('aria-current', 'true');

        act(() => blockOf('plan').focus());
        await userEvent.keyboard('{Enter}');

        expect(onSelect).toHaveBeenLastCalledWith(lanes[0].blocks[0], lanes[0]);

        await userEvent.keyboard(' ');

        expect(onSelect).toHaveBeenCalledTimes(3);
    });

    it('marks the block the app names as selected, with or without onSelect', () => {
        const { rerender } = render(<RunLanes lanes={crewLanes(T0)} now={T0} selectedId="fix" />);

        expect(blockOf('fix')).toHaveAttribute('aria-current', 'true');
        expect(blockOf('draft')).not.toHaveAttribute('aria-current');

        rerender(<RunLanes lanes={crewLanes(T0)} now={T0} selectedId={null} onSelect={vi.fn()} />);

        expect(document.querySelectorAll('[aria-current]')).toHaveLength(0);
    });

    it('selects nothing without onSelect', async () => {
        render(<RunLanes lanes={crewLanes(T0)} now={T0} />);

        await userEvent.click(blockOf('draft'));

        expect(blockOf('draft')).not.toHaveAttribute('aria-current');
    });

    /*
     | The lanes are one Tab stop: the blocks shown take turns holding it,
     | and the arrow keys move between them.
     */
    it('keeps one Tab stop among the blocks shown', async () => {
        render(<RunLanes lanes={projectLanes(T0)} now={T0} windowMs={30 * MINUTE} />);

        const stops = [...document.querySelectorAll('[data-block-id]')].filter((element) => element.getAttribute('tabindex') === '0');

        expect(stops.map((element) => (element as HTMLElement).dataset.blockId)).toEqual(['run-81/2']);
        expect(blockOf('run-81/1')).not.toHaveAttribute('tabindex');

        await userEvent.tab();

        expect(blockOf('run-81/2')).toHaveFocus();
    });

    it('moves along a lane with Left and Right, and to its ends with Home and End', async () => {
        render(<RunLanes lanes={crewLanes(T0)} now={T0} />);

        act(() => blockOf('draft').focus());
        await userEvent.keyboard('{ArrowRight}');

        expect(blockOf('fix')).toHaveFocus();
        expect(blockOf('fix')).toHaveAttribute('tabindex', '0');
        expect(blockOf('draft')).toHaveAttribute('tabindex', '-1');

        await userEvent.keyboard('{ArrowRight}');

        expect(blockOf('fix')).toHaveFocus();

        await userEvent.keyboard('{ArrowLeft}{Home}');

        expect(blockOf('draft')).toHaveFocus();

        await userEvent.keyboard('{End}');

        expect(blockOf('fix')).toHaveFocus();
    });

    /*
     | Up and Down go to the next lane's block nearest in time, skipping a
     | lane with nothing shown.
     */
    it('moves between lanes with Up and Down, to the block nearest in time', async () => {
        const lanes = [...crewLanes(T0).slice(0, 2), lane('empty'), ...crewLanes(T0).slice(2)];

        render(<RunLanes lanes={lanes} now={T0} />);

        act(() => blockOf('plan').focus());
        await userEvent.keyboard('{ArrowDown}');

        expect(blockOf('draft')).toHaveFocus();

        act(() => blockOf('fix').focus());
        await userEvent.keyboard('{ArrowDown}');

        expect(blockOf('recheck')).toHaveFocus();

        await userEvent.keyboard('{ArrowDown}{ArrowDown}');

        expect(blockOf('sign-off')).toHaveFocus();

        await userEvent.keyboard('{ArrowUp}');

        expect(blockOf('recheck')).toHaveFocus();
    });

    it('leaves keys pressed on a decision’s buttons to the buttons', async () => {
        const onAnswer = vi.fn();

        render(<RunLanes lanes={crewLanes(T0)} now={T0} onAnswer={onAnswer} />);

        screen.getByRole('button', { name: 'Reject Sign-off' }).focus();
        await userEvent.keyboard('{ArrowLeft}');

        expect(screen.getByRole('button', { name: 'Reject Sign-off' })).toHaveFocus();
    });
});

/*
 | The first review's findings (rr/pr31-code.md and rr/pr31-sec.md), each
 | with the test that failed at 737633f.
 */
describe('RunLanes with times at the edges of what a Date holds', () => {
    const live = block('r', 'running', -10);
    const ticks = () => document.querySelectorAll('[data-part="tick"]').length;
    const gridLines = () => document.querySelectorAll('[data-part="grid-line"]').length;

    /* code M1, sec M2: one bad timestamp must neither crash the lanes nor flood the axis. */
    it.each([
        ['a block at the last moment a Date holds', [lane('a', { id: 'e', name: 'E', status: 'done', start: 8.64e15 })], undefined],
        ['the first moment a Date holds, next to a live block', [lane('a', { id: 's', name: 'S', status: 'done', start: -8.64e15, end: -8.64e15 + SECOND }, live)], undefined],
        ['a windowMs of MAX_SAFE_INTEGER', [lane('a', live)], Number.MAX_SAFE_INTEGER],
        ['a windowMs of 1e16', [lane('a', live)], 1e16],
        ['a windowMs of 1e300', [lane('a', live)], 1e300],
        ['epoch microseconds, next to a live block', [lane('a', { id: 'u', name: 'U', status: 'done', start: T0 * 1_000 }, live)], undefined],
        ['Go’s zero time, next to a live block', [lane('a', { id: 'g', name: 'G', status: 'done', start: '0001-01-01T00:00:00Z' }, live)], undefined],
        ['epoch 0, next to a live block', [lane('a', { id: 'z', name: 'Z', status: 'done', start: 0 }, live)], undefined],
    ] as [string, RunLane[], number | undefined][])('draws %s, with at most 24 ticks', (_name, lanes, windowMs) => {
        expect(() => render(<RunLanes lanes={lanes} now={T0} windowMs={windowMs} timeZone="UTC" />)).not.toThrow();
        expect(ticks()).toBeLessThanOrEqual(24);
        expect(gridLines()).toBeLessThanOrEqual(24);
    });

    /* A block that began before the window is drawn from its edge, with a mark, and says when it began. */
    it('marks a block that began before the window, and says when it began', () => {
        render(<RunLanes lanes={projectLanes(T0)} now={T0} windowMs={30 * MINUTE} timeZone="UTC" />);

        expect(blockOf('run-81/2').querySelector('[data-part="started-earlier"]')).toBeInTheDocument();
        expect(blockOf('run-81/2')).toHaveTextContent(/From 1:2\d:\d\d PM/);
        expect(blockOf('run-81/3').querySelector('[data-part="started-earlier"]')).toBeNull();
    });
});

describe('RunLanes handoffs from a live giver', () => {
    afterEach(() => vi.restoreAllMocks());

    /* code M2: a lead still running hands work on at the handoff's moment, not at now. */
    it('starts a line at the handoff’s moment inside a giver still live', () => {
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1_000);

        const lanes = [
            lane('lead', block('l', 'running', 0)),
            lane('worker', block('w', 'running', 60, undefined, { handoff: { from: 'l', at: at(60) } })),
        ];
        const { container } = render(<RunLanes lanes={lanes} now={T0 + 600 * SECOND} />);
        const [x1, , , , , , x2] = container
            .querySelector('[data-part="handoff"]')!
            .getAttribute('d')!
            .match(/-?[\d.]+/g)!
            .map(Number);

        expect(x1).toBeLessThanOrEqual(x2);
        expect(x1).toBeCloseTo(100, 0);
    });
});

describe('RunLanes first data and another run', () => {
    const withoutSignOffHandoff = (lanes: RunLane[]) =>
        lanes.map((each) => (each.id === 'reviewer' ? { ...each, blocks: each.blocks.map((part) => ({ ...part, handoff: null })) } : each));
    const announcer = () => document.querySelector('[data-slot="run-lanes-announcer"]')!;

    /* code M3: lanes drawn empty while loading, then filled, light nothing and announce nothing. */
    it('takes the first data after lanes drawn empty as history', () => {
        vi.useFakeTimers({ now: T0 });

        const { rerender } = render(<RunLanes lanes={[]} now={T0} />);

        rerender(<RunLanes lanes={withoutSignOffHandoff(crewLanes(T0))} now={T0} />);
        act(() => {
            vi.advanceTimersByTime(1_100);
        });

        expect(document.querySelectorAll('[data-lit]')).toHaveLength(0);
        expect(announcer()).toBeEmptyDOMElement();

        rerender(<RunLanes lanes={crewLanes(T0)} now={T0} />);

        expect(blockOf('sign-off')).toHaveAttribute('data-lit', 'true');
    });

    /* code M3: an app names its run with `id`; another run lights nothing and keeps no selection. */
    it('draws another run afresh, lighting nothing and keeping no selection', async () => {
        const onSelect = vi.fn();
        const { rerender } = render(<RunLanes id="run-1" lanes={withoutSignOffHandoff(crewLanes(T0))} now={T0} onSelect={onSelect} />);

        await userEvent.click(blockOf('draft'));

        expect(blockOf('draft')).toHaveAttribute('aria-current', 'true');

        rerender(<RunLanes id="run-2" lanes={crewLanes(T0)} now={T0} onSelect={onSelect} />);

        expect(document.querySelectorAll('[data-lit]')).toHaveLength(0);
        expect(document.querySelectorAll('[aria-current]')).toHaveLength(0);
    });

    /* sec N1: a handoff whose text grows is the same handoff, and arrivals within a second are told together. */
    it('announces a handoff once however often its text grows, and joins arrivals within a second', () => {
        vi.useFakeTimers({ now: T0 });

        const given = (text: string | null, other = false) => [
            lane(
                'a',
                block('x', 'done', 0, 30),
                block('y', 'running', 30, undefined, { handoff: text === null ? null : { from: 'x', at: at(30), text } }),
                block('z', 'running', 31, undefined, { handoff: other ? { from: 'x', at: at(31), text: 'more' } : null }),
            ),
        ];
        const told: string[] = [];
        const { rerender } = render(<RunLanes lanes={given(null)} now={T0 + MINUTE} />);
        const listen = () => {
            const text = announcer().textContent ?? '';

            if (text !== '' && text !== told.at(-1)) {
                told.push(text);
            }
        };

        rerender(<RunLanes lanes={given('a')} now={T0 + MINUTE} />);
        act(() => {
            vi.advanceTimersByTime(300);
        });
        rerender(<RunLanes lanes={given('a', true)} now={T0 + MINUTE} />);

        for (let words = 2; words <= 20; words += 1) {
            act(() => {
                vi.advanceTimersByTime(250);
            });
            rerender(<RunLanes lanes={given(Array(words).fill('a').join(' '), true)} now={T0 + MINUTE} />);
            listen();
        }

        act(() => {
            vi.advanceTimersByTime(2_000);
        });
        listen();

        expect(told).toHaveLength(1);
        expect(told[0]).toMatch(/^Handoff from x to y: a.*\. Handoff from x to z: more\.$/);
    });
});

describe('RunLanes with repeated ids and malformed data', () => {
    afterEach(() => vi.restoreAllMocks());

    /* code L1, sec L1: the first block of an id is kept, so React keys, the Tab stop and the arrows each find one block. */
    it('keeps the first block of a repeated id: one key, one Tab stop, and arrows that work', async () => {
        const error = vi.spyOn(console, 'error');

        render(
            <RunLanes
                lanes={[lane('a', block('task', 'done', 0, 10), block('task', 'done', 20, 30, { attempt: 2 })), lane('b', block('task', 'done', 40, 50), block('v', 'done', 60, 70))]}
                now={T0}
            />,
        );

        expect(error.mock.calls.filter(([message]) => /same key/i.test(String(message)))).toEqual([]);
        expect(document.querySelectorAll('[data-block-id="task"]')).toHaveLength(1);
        expect([...document.querySelectorAll('[data-block-id]')].filter((element) => element.getAttribute('tabindex') === '0')).toHaveLength(1);
        expect(blockIds('b')).toEqual(['v']);

        act(() => blockOf('task').focus());
        await userEvent.keyboard('{ArrowDown}');

        expect(blockOf('v')).toHaveFocus();
    });

    it('leaves no ghost block or decision behind a repeated block id', () => {
        const gate = (visit: number, status: RunStatus) =>
            block('gate', status, -(10 - visit), status === 'done' ? -1 : undefined, { name: `Visit ${visit}`, visit, reason: `Visit ${visit}?` });
        const { rerender } = render(<RunLanes now={T0} onAnswer={() => {}} lanes={[lane('a', gate(2, 'needs-person'), gate(1, 'needs-person'))]} />);

        rerender(
            <RunLanes
                now={T0}
                onAnswer={() => {}}
                lanes={[lane('a', block('other', 'needs-person', -5, undefined, { reason: 'Other?' }), gate(2, 'done'), gate(1, 'done'))]}
            />,
        );

        expect([...document.querySelectorAll('[data-part="decision"]')].map((decision) => decision.getAttribute('data-decision-for'))).toEqual(['other']);
        expect(document.querySelectorAll('[data-block-id="gate"]')).toHaveLength(1);
    });

    it('leaves no ghost lane behind a repeated lane id', () => {
        const { rerender } = render(<RunLanes now={T0} lanes={[{ id: 'x', name: 'A', blocks: [] }, { id: 'x', name: 'B', blocks: [] }]} />);

        rerender(<RunLanes now={T0} lanes={[{ id: 'y', name: 'C', blocks: [] }, { id: 'x', name: 'A', blocks: [] }]} />);

        expect(document.querySelectorAll('[data-lane-id]')).toHaveLength(2);
    });

    /* sec L3: a host's JSON may hold anything; what is not a lane or a block is left out. */
    it('draws lanes whose entries are not all lanes and blocks', () => {
        const lanes = [
            null,
            { id: 'w', name: 'W', blocks: [null, 7] },
            { id: 'v', name: 'V', blocks: null },
            { id: 'u', name: 'U', blocks: 'abc' },
            lane('t', block('s', 'running', 0, undefined, { visit: Symbol('visit') as unknown as number, attempt: {} as unknown as number })),
        ] as unknown as RunLane[];

        expect(() => render(<RunLanes lanes={lanes} now={T0 + MINUTE} />)).not.toThrow();
        expect(document.querySelectorAll('[data-lane-id]')).toHaveLength(4);
        expect(blockOf('s')).toHaveTextContent('s. Running.');
    });
});

describe('RunLanes with many blocks', () => {
    const many = (count: number) => [
        lane(
            'a',
            ...Array.from({ length: count }, (_, index) => block(`b${index}`, 'done', index * 2, index * 2 + 1)),
        ),
    ];

    /*
     | code L4, sec L2: at most 2,000 lanes and blocks are drawn together,
     | the latest blocks first, and the rest on request: here one lane and
     | 1,999 blocks.
     */
    it('draws at most 2,000 lanes and blocks, then shows more on request, saying so and taking focus to the first shown', async () => {
        render(<RunLanes lanes={many(2_500)} now={T0 + 6_000 * SECOND} />);

        expect(document.querySelectorAll('[data-block-id]')).toHaveLength(1_999);
        expect(blockOf('b2499')).toBeInTheDocument();
        expect(document.querySelector('[data-block-id="b0"]')).toBeNull();
        expect(document.querySelector('[data-part="more"]')).toHaveTextContent('501 blocks are not drawn.');

        await userEvent.click(screen.getByRole('button', { name: 'Show 501 more blocks' }));

        expect(document.querySelectorAll('[data-block-id]')).toHaveLength(2_500);
        expect(screen.queryByRole('button', { name: /^Show .* more/ })).toBeNull();
        expect(document.querySelector('[data-slot="run-lanes-announcer"]')).toHaveTextContent('501 earlier blocks shown.');
        expect(blockOf('b0')).toHaveFocus();
    }, 20_000);
});

describe('RunLanes keys, edges and phones', () => {
    /* code N1: Space on a block that cannot be selected does not scroll the page. */
    it('keeps Space on a block from scrolling the page, selectable or not', () => {
        render(<RunLanes lanes={crewLanes(T0)} now={T0} />);

        expect(fireEvent.keyDown(blockOf('draft'), { key: ' ' })).toBe(false);
    });

    /* code L2: no looping pulse; a live block shows it is live by growing into now. */
    it('grows a live block’s edge without a looping pulse', () => {
        render(<RunLanes lanes={crewLanes(T0)} now={T0} />);

        const edges = [...document.querySelectorAll('[data-part="growing"]')];

        expect(edges.length).toBeGreaterThan(0);
        expect(edges.filter((edge) => edge.className.includes('animate-pulse'))).toEqual([]);
    });

    /* code L3: lane names stay in view as the lanes scroll, and the grid sits behind blocks and buttons. */
    it('keeps lane names on the left as the lanes scroll, and draws the grid behind blocks and buttons', () => {
        render(<RunLanes lanes={crewLanes(T0)} now={T0} onAnswer={vi.fn()} />);

        const name = laneOf('Writer').querySelector('[data-part="lane-name"]')!.parentElement!;

        expect(name).toHaveClass('sticky', 'left-0', 'bg-background');
        expect(document.querySelector('[data-part="grid"]')).toHaveClass('-z-10');
        expect(document.querySelector('[data-slot="run-lanes-body"]')).toHaveClass('isolate');
    });
});

/*
 | With #26's round-2 helpers (rr/pr30-pr31-decisions.md, [after #26]):
 | its duplicate-id warning, its guard for data that is not text, and its
 | isolates in joined titles.
 */
describe('RunLanes with #26’s rules for ids and text', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
    });

    /* code L1, sec L1: a development warning, once for each set of ids given twice, as #26's tree warns. */
    it('warns once in development of the ids given twice, naming 20 and counting the rest, with controls escaped', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const repeated = (count: number) => [
            lane('a', ...Array.from({ length: count }, (_, index) => block(`b${index}`, 'done', index, index + 1))),
            lane('b', ...Array.from({ length: count }, (_, index) => block(`b${index}`, 'done', index, index + 1))),
        ];
        const { rerender } = render(<RunLanes lanes={repeated(22)} now={T0} />);

        rerender(<RunLanes lanes={repeated(22)} now={T0} />);

        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toContain('"b0", "b1"');
        expect(warn.mock.calls[0][0]).toContain('"b19", and 2 more,');

        rerender(<RunLanes lanes={[lane('x', block('\u202Eevil', 'done', 0, 1)), lane('x', block('y', 'done', 1, 2))]} now={T0} />);

        expect(warn).toHaveBeenCalledTimes(2);
        expect(warn.mock.calls[1][0]).toContain('"x"');

        rerender(<RunLanes lanes={[lane('a', block('\u202Eevil', 'done', 0, 1), block('\u202Eevil', 'done', 1, 2))]} now={T0} />);

        expect(warn.mock.calls[2][0]).toContain('"\\u{202E}evil"');
    });

    it('does no work toward the warning in a production build', () => {
        vi.stubEnv('NODE_ENV', 'production');

        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        render(<RunLanes lanes={[lane('a', block('x', 'done', 0, 1)), lane('a', block('y', 'done', 1, 2))]} now={T0} />);

        expect(warn).not.toHaveBeenCalled();
    });

    /* sec L3: a host's JSON may send any value where text goes; the lanes draw what comes rather than throw. */
    it('draws text that is not a string: a number as itself, anything else as none, a missing name as the id', () => {
        const lanes = [
            { id: 'w', name: null, caption: 7, blocks: [block('x', 'running', 0, undefined, { name: null as unknown as string, activity: 7 as unknown as string })] },
            {
                id: 'v',
                name: 42,
                blocks: [
                    block('y', 'needs-person', 10, undefined, { name: 42 as unknown as string, reason: {} as unknown as string }),
                    block('z', 'done', 0, 5, { name: undefined as unknown as string, handoff: { from: 'x', text: {} as unknown as string } }),
                ],
            },
        ] as unknown as RunLane[];

        expect(() => render(<RunLanes lanes={lanes} now={T0 + MINUTE} onAnswer={vi.fn()} />)).not.toThrow();
        expect(screen.getByRole('group', { name: 'w' })).toHaveAccessibleDescription('7');
        expect(screen.getByRole('group', { name: '42' })).toBeInTheDocument();
        expect(blockOf('x')).toHaveTextContent(/^x\. Running\. .* 7\.$/);
        expect(blockOf('y').querySelector('[data-part="name"]')).toHaveTextContent('42');
        expect(blockOf('z').querySelector('[data-part="name"]')).toHaveTextContent('z');
        expect(decisionOf('y')).toHaveTextContent('42 asks: It does not say what it asks.');
        expect(blockOf('y')).not.toHaveTextContent('[object Object]');
        expect(blockOf('z')).toHaveTextContent('Handed work by x, in w.');
    });

    /* sec N2: a title that joins the host's text with the lanes' own words sets each part of it apart, as #26's do. */
    it('sets the host’s text apart in a block’s title, and not in what a screen reader hears', () => {
        const RLM = '\u200F';
        const lanes = [
            lane('a', block('g', 'done', 0, 10, { name: `שער${RLM}`, activity: `act\u061C` })),
            { id: 'b', name: 'Checks', blocks: [block('h', 'done', 10, 20, { name: 'Next', handoff: { from: 'g', text: 'notes' } })] },
        ];

        render(<RunLanes lanes={lanes} now={T0 + MINUTE} timeZone="UTC" />);

        const title = (id: string) => blockOf(id).querySelector('[title]')!.getAttribute('title')!;

        expect(title('g').startsWith('\u2068שער\u2069. ')).toBe(true);
        expect(title('g')).toContain('\u2068act\u2069.');
        expect(title('h')).toContain('Handed work by \u2068שער\u2069, in \u2068a\u2069: \u2068notes\u2069.');
        expect(title('g')).not.toMatch(/[\u200E\u200F\u061C]/);
        expect(blockOf('g').querySelector('.sr-only')!.textContent).not.toMatch(/[\u2066-\u2069]/);
        expect(screen.getByRole('group', { name: 'Checks' })).toBeInTheDocument();
    });
});

/*
 | With #26's click guard and answer latch ([after #26 guard]; code M4,
 | sec M1): a gate takes one answer, and a pointer's click counts only once
 | the button has stood half a second where it is.
 */
describe('RunLanes answers, guarded', () => {
    const gate = (id: string, start: number, extra: Partial<RunPart> = {}) =>
        block(id, 'needs-person', start, undefined, { name: id, reason: `${id}?`, ...extra });
    /** Sets the guard's clock to `ms` and keeps it there. */
    const clockAt = (ms: number) => vi.mocked(clickClock.now).mockImplementation(() => ms);
    const approve = (id: string) => within(decisionOf(id)).getByRole('button', { name: new RegExp(`^Approv(e|ing) ${id}`) });
    const press = (button: HTMLElement, detail: number) => {
        fireEvent.pointerDown(button);
        fireEvent.click(button, { detail });
    };

    afterEach(() => vi.restoreAllMocks());

    it('sends one answer for a double click on Approve, and takes no Reject after it until the gate moves on', async () => {
        const onAnswer = vi.fn();

        render(<RunLanes lanes={[lane('a', gate('g', 0))]} now={T0 + MINUTE} onAnswer={(part, answer) => onAnswer(part.id, answer)} />);

        await userEvent.dblClick(approve('g'));
        await userEvent.click(within(decisionOf('g')).getByRole('button', { name: 'Reject g' }));

        expect(onAnswer.mock.calls).toEqual([['g', 'approve']]);
        expect(approve('g')).toHaveAccessibleName('Approving g…');
        expect(approve('g')).toHaveAttribute('aria-disabled', 'true');
        expect(within(decisionOf('g')).getByRole('button', { name: 'Reject g' })).toHaveAttribute('aria-disabled', 'true');
    });

    /* sec M1: the host moves an answered gate on, and the next gate's decision moves up into its place under the pointer. */
    it('answers one gate for a double click when the next gate moves into the first one’s place', () => {
        const onAnswer = vi.fn();
        const lanes = (first: RunStatus) => [lane('a', gate('g1', 0, { status: first }), gate('g2', 10))];

        clockAt(0);

        const { rerender } = render(<RunLanes lanes={lanes('needs-person')} now={T0 + MINUTE} onAnswer={(part, answer) => onAnswer(part.id, answer)} />);

        clockAt(1_000);
        press(approve('g1'), 1);
        rerender(<RunLanes lanes={lanes('running')} now={T0 + MINUTE} onAnswer={(part, answer) => onAnswer(part.id, answer)} />);
        clockAt(1_100);
        press(approve('g2'), 2);

        expect(onAnswer.mock.calls).toEqual([['g1', 'approve']]);
    });

    it('takes no pointer click on an Approve that has just appeared, and a key press at once', () => {
        const onAnswer = vi.fn();
        const lanes = (status: RunStatus) => [lane('a', block('g', status, 0, undefined, { reason: 'Ship?' }))];

        clockAt(0);

        const { rerender } = render(<RunLanes lanes={lanes('running')} now={T0 + MINUTE} onAnswer={onAnswer} />);

        clockAt(5_000);
        rerender(<RunLanes lanes={lanes('needs-person')} now={T0 + MINUTE} onAnswer={onAnswer} />);
        press(approve('g'), 1);

        expect(onAnswer).not.toHaveBeenCalled();

        fireEvent.click(approve('g'), { detail: 0 });

        expect(onAnswer).toHaveBeenCalledTimes(1);
    });

    /* sec M1: in a live window a decision drifts left as the window slides; a press just after it moved does not count. */
    it('waits again when a decision drifts as a live window slides', () => {
        const onAnswer = vi.fn();
        let drift = 0;
        const rect = HTMLElement.prototype.getBoundingClientRect;

        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            return this.dataset.part === 'decision' ? DOMRect.fromRect({ x: 600 - drift, y: 100, width: 200, height: 30 }) : rect.call(this);
        });

        const lanes = [lane('a', block('r', 'running', 0), gate('g', 30))];

        clockAt(0);

        const { rerender } = render(<RunLanes lanes={lanes} now={T0 + MINUTE} windowMs={15 * MINUTE} onAnswer={onAnswer} />);

        // The view checks its guards after its commits while the pointer is over it (#26's useSettleLayout).
        fireEvent.pointerOver(decisionOf('g'));
        clockAt(2_000);
        drift = 1.3;
        rerender(<RunLanes lanes={lanes} now={T0 + MINUTE + SECOND} windowMs={15 * MINUTE} onAnswer={onAnswer} />);
        clockAt(2_000 + SETTLE_MS - 100);
        press(approve('g'), 1);

        expect(onAnswer).not.toHaveBeenCalled();

        clockAt(2_000 + SETTLE_MS + 100);
        press(approve('g'), 1);

        expect(onAnswer).toHaveBeenCalledTimes(1);
    });

    it('shows the host’s error on the gate it was for, and takes an answer again', async () => {
        const onAnswer = vi.fn();
        const lanes = [lane('a', gate('g', 0))];
        const view = (answerError?: string) => (
            <RunLanes lanes={lanes} now={T0 + MINUTE} onAnswer={(_part, answer) => onAnswer(answer)} answerError={answerError} />
        );
        const { rerender } = render(view());

        await userEvent.click(approve('g'));
        rerender(view('The gate was answered elsewhere.'));

        expect(within(decisionOf('g').parentElement!).getByRole('alert')).toHaveTextContent('The answer was not taken');
        expect(within(decisionOf('g').parentElement!).getByRole('alert')).toHaveTextContent('The gate was answered elsewhere.');
        expect(approve('g')).not.toHaveAttribute('aria-disabled');

        await userEvent.click(approve('g'));

        expect(onAnswer.mock.calls).toEqual([['approve'], ['approve']]);
    });

    it('shows the host’s error over the lanes when nothing was sent', () => {
        render(<RunLanes lanes={[lane('a', gate('g', 0))]} now={T0 + MINUTE} onAnswer={vi.fn()} answerError="The server is away." />);

        const alert = screen.getByRole('alert');

        expect(alert).toHaveTextContent('The server is away.');
        expect(decisionOf('g').contains(alert)).toBe(false);
    });
});

/*
 | The lean review's round (rr/rv-rr-decisions.md): #26's exported answer
 | buttons, the shadow-root rule, "Show more"'s focus, lanes in the budget,
 | the live window held still while the person aims at it, and path keys.
 */
describe('RunLanes answers, with #26’s answer buttons', () => {
    const gate = (id: string, start: number) => block(id, 'needs-person', start, undefined, { name: id, reason: `${id}?` });
    const answerButton = (id: string, word: RegExp) => within(decisionOf(id)).getByRole('button', { name: word });

    afterEach(() => vi.restoreAllMocks());

    it('outlines a focused Approve or Reject as the run views do, not with the shared Button’s ring', () => {
        render(<RunLanes lanes={[lane('a', gate('g', 0))]} now={T0 + MINUTE} onAnswer={vi.fn()} />);

        for (const button of [answerButton('g', /^Approve g$/), answerButton('g', /^Reject g$/)]) {
            expect(button).toHaveClass('focus-visible:outline-solid', 'focus-visible:outline-foreground');
        }
    });

    it('takes no answer from a key held down past its repeat', () => {
        const onAnswer = vi.fn();

        render(<RunLanes lanes={[lane('a', gate('g', 0))]} now={T0 + MINUTE} onAnswer={onAnswer} />);

        fireEvent.keyDown(answerButton('g', /^Approve g$/), { key: 'Enter', repeat: true });
        fireEvent.click(answerButton('g', /^Approve g$/), { detail: 0 });

        expect(onAnswer).not.toHaveBeenCalled();

        fireEvent.keyDown(answerButton('g', /^Approve g$/), { key: 'Enter' });
        fireEvent.click(answerButton('g', /^Approve g$/), { detail: 0 });

        expect(onAnswer).toHaveBeenCalledTimes(1);
    });

    /* #26's latch pins a message to the gate answered last: that gate takes an answer again, and the other still waits. */
    it('frees only the gate answered last when the host’s message comes', () => {
        const lanes = [lane('a', gate('g1', 0), gate('g2', 10))];
        const view = (answerError: string | null) => <RunLanes lanes={lanes} now={T0 + MINUTE} onAnswer={vi.fn()} answerError={answerError} />;
        const { rerender } = render(view(null));

        fireEvent.click(answerButton('g1', /^Approve g1$/), { detail: 0 });
        fireEvent.click(answerButton('g2', /^Approve g2$/), { detail: 0 });
        rerender(view('Not now.'));

        expect(answerButton('g1', /^Approving g1…$/)).toHaveAttribute('aria-disabled', 'true');
        expect(answerButton('g2', /^Approve g2$/)).not.toHaveAttribute('aria-disabled');
        expect(within(decisionOf('g2').parentElement!).getByRole('alert')).toHaveTextContent('Not now.');
    });
});

/*
 | rv-rr L1: Tailwind's borders, rings, shadows and one-axis translates read
 | --tw-* variables that only an @property rule sets, and a shadow root
 | never sets them. Each is written with values of its own, as #26 did in
 | its own files (D24).
 */
describe('RunLanes in a shadow root', () => {
    const lanes = (handoff: RunPart['handoff']) => [
        lane('a', block('d', 'done', -120, -60), block('h', 'running', -50, undefined, { handoff }), block('g', 'needs-person', -30, undefined, { reason: 'Ship?' })),
    ];

    it('gives every border a style, and draws the selection, a block’s shadow and the labels’ shifts with values of their own', () => {
        render(<RunLanes lanes={lanes(null)} now={T0} selectedId="d" onAnswer={() => {}} />);

        const done = blockOf('d');

        expect(done).toHaveClass('border-solid', 'outline-solid', '[outline-width:2px]', 'outline-primary');
        expect(done.className).toContain('[box-shadow:');
        expect(done.className).not.toMatch(/(^|\s)(shadow-|ring-\d|inset-ring)/);

        for (const part of ['[data-part="now"]', '[data-lane-id="a"]', '[data-part="baseline"]', '[data-part="decision"]']) {
            expect(document.querySelector(part)).toHaveClass('border-solid');
        }

        const shifted = [...document.querySelectorAll('[data-part="tick"], [data-part="now-label"]')];

        expect(shifted.length).toBeGreaterThan(1);
        expect(shifted.filter((label) => /(^|\s)-?translate-/.test(label.className))).toEqual([]);
        expect(document.querySelector('[data-part="now-label"]')).toHaveClass('[translate:50%_0]');
    });

    it('lights a block with a box-shadow of its own', () => {
        const { rerender } = render(<RunLanes lanes={lanes(null)} now={T0} />);

        rerender(<RunLanes lanes={lanes({ from: 'd', at: at(-60) })} now={T0} />);

        expect(blockOf('h')).toHaveAttribute('data-lit', 'true');
        expect(blockOf('h')).toHaveClass('[box-shadow:inset_0_0_0_2px_var(--color-info-line)]');
        expect(blockOf('h').className).not.toContain('inset-ring');
    });

    it('draws in an open shadow root', () => {
        const { host, mount } = inShadow();

        try {
            render(<RunLanes lanes={lanes(null)} now={T0} onAnswer={() => {}} />, { container: mount });

            expect(mount.querySelectorAll('[data-block-id]')).toHaveLength(3);
        } finally {
            host.remove();
        }
    });
});

describe('RunLanes Show more and the budget', () => {
    /* rv-rr L2: "Show more" outlines its focus as the run views' buttons do: the shared Button's ring is 1.21:1. */
    it('outlines a focused Show more as the run views’ buttons do, with a border of its own', () => {
        const blocks = Array.from({ length: 2_001 }, (_, index) => block(`b${index}`, 'done', index * 2, index * 2 + 1));

        render(<RunLanes lanes={[lane('a', ...blocks)]} now={T0 + 5_000 * SECOND} />);

        expect(screen.getByRole('button', { name: /^Show \d+ more blocks?$/ })).toHaveClass(
            'focus-visible:outline-solid',
            'focus-visible:outline-foreground',
            'border-solid',
        );
    });

    /* rv-rr L3: lanes count toward the 2,000 budget, with the blocks. */
    it('draws at most 2,000 lanes and blocks together, then more on request', async () => {
        const lanes = Array.from({ length: 10_000 }, (_, index) => lane(`l${index}`, block(`b${index}`, index === 0 ? 'running' : 'done', -600 + index / 100, index === 0 ? undefined : -300)));
        const { rerender } = render(<RunLanes lanes={lanes} now={T0} />);

        rerender(<RunLanes lanes={lanes} now={T0 + SECOND} />);

        const drawn = () => document.querySelectorAll('[data-lane-id]').length + document.querySelectorAll('[data-block-id]').length;

        expect(drawn()).toBeLessThanOrEqual(2_000);
        expect(document.querySelectorAll('[data-lane-id]').length).toBeGreaterThan(0);

        await userEvent.click(screen.getByRole('button', { name: /^Show 2,000 more/ }));

        expect(drawn()).toBeLessThanOrEqual(4_000);
        expect(drawn()).toBeGreaterThan(2_000);
    }, 20_000);
});

/*
 | rv-rr's decision on the drifting decision: while the pointer is over the
 | lanes, or focus is in them, the live window holds still, so a decision
 | moves only when the person is not aiming at it.
 */
describe('RunLanes held still while aimed at', () => {
    const lanes = [lane('a', block('r', 'running', 0), block('g', 'needs-person', 30, undefined, { reason: 'Ship?' }))];
    const body = () => document.querySelector<HTMLElement>('[data-slot="run-lanes-body"]')!;
    const from = () => Number(body().style.getPropertyValue('--lanes-from'));
    const frame = () => document.querySelector<HTMLElement>('[data-slot="run-lanes"]')!;
    const tick = (ms = SECOND) =>
        act(() => {
            vi.advanceTimersByTime(ms);
        });

    beforeEach(() => vi.useFakeTimers({ now: T0 + 5 * MINUTE }));
    afterEach(() => vi.restoreAllMocks());

    it('holds the window, and the decision with it, for three ticks while the pointer is over the lanes', () => {
        render(<RunLanes lanes={lanes} windowMs={15 * MINUTE} onAnswer={vi.fn()} />);
        fireEvent.pointerOver(frame());

        const held = from();

        tick();
        tick();
        tick();

        expect(from()).toBe(held);
    });

    it('slides on again once the pointer leaves, and holds while focus is in the lanes', () => {
        render(<RunLanes lanes={lanes} windowMs={15 * MINUTE} onAnswer={vi.fn()} />);
        fireEvent.pointerOver(frame());
        tick();

        const held = from();

        fireEvent.pointerOut(frame(), { relatedTarget: document.body });
        tick();

        expect(from()).toBeGreaterThan(held);

        act(() => blockOf('r').focus());

        const focused = from();

        tick();
        tick();

        expect(from()).toBe(focused);

        act(() => blockOf('r').blur());
        tick();

        expect(from()).toBeGreaterThan(focused);
    });

    /* With the window held, a decision does not drift under the pointer, so its guard does not wait again at each tick. */
    it('counts a click 600 ms after the pointer reached Approve, with a tick between', () => {
        const onAnswer = vi.fn();
        const rect = HTMLElement.prototype.getBoundingClientRect;

        // A decision stands where its block starts in the window: it moves 2 px a second as the window slides.
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            return this.dataset.part === 'decision' ? DOMRect.fromRect({ x: 800 - from() * 2, y: 100, width: 200, height: 30 }) : rect.call(this);
        });
        vi.mocked(clickClock.now).mockImplementation(() => 0);

        render(<RunLanes lanes={lanes} windowMs={15 * MINUTE} onAnswer={onAnswer} />);

        const approve = within(decisionOf('g')).getByRole('button', { name: 'Approve g' });

        vi.mocked(clickClock.now).mockImplementation(() => 10_000);
        fireEvent.pointerOver(approve);
        vi.mocked(clickClock.now).mockImplementation(() => 10_300);
        tick();
        vi.mocked(clickClock.now).mockImplementation(() => 10_600);
        fireEvent.pointerDown(approve);
        fireEvent.click(approve, { detail: 1 });

        expect(onAnswer).toHaveBeenCalledTimes(1);
    });
});

describe('RunLanes handoff path keys', () => {
    afterEach(() => vi.restoreAllMocks());

    /* rv-rr Nit: `${from}>${to}` gave ('a>b', 'c') and ('a', 'b>c') one key. */
    it('keys each handoff’s path by its two ids, so ids holding > do not share a key', () => {
        const error = vi.spyOn(console, 'error');

        render(
            <RunLanes
                lanes={[
                    lane(
                        'x',
                        block('a>b', 'done', 0, 10),
                        block('c', 'done', 20, 30, { handoff: { from: 'a>b' } }),
                        block('a', 'done', 40, 50),
                        block('b>c', 'done', 60, 70, { handoff: { from: 'a' } }),
                    ),
                ]}
                now={T0 + MINUTE}
            />,
        );

        expect(document.querySelectorAll('[data-part="handoff"]')).toHaveLength(2);
        expect(error.mock.calls.filter(([message]) => /same key/i.test(String(message)))).toEqual([]);
    });
});
