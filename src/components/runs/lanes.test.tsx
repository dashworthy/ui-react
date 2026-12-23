import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

/** The decision shown under the waiting block whose id is `id`. */
const decisionOf = (id: string) => document.querySelector<HTMLElement>(`[data-decision-for="${CSS.escape(id)}"]`)!;

/** The ids of a lane's blocks, in order. */
const blockIds = (name: string) =>
    within(laneOf(name))
        .getAllByRole('listitem')
        .map((item) => item.dataset.blockId);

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

        expect(blockOf('x').style.left).toBe('0%');
        expect(blockOf('x').style.width).toBe('25%');
        expect(blockOf('y').style.left).toBe('50%');
        expect(blockOf('y').style.width).toBe('50%');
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
        expect(crossing.style.left).toBe('0%');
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
        expect(blockOf('y').style.width).toBe('50%');
        expect(blockOf('y')).toHaveTextContent('still going, 30s');

        act(() => {
            vi.advanceTimersByTime(60 * SECOND);
        });

        expect(blockOf('y').style.width).toBe('75%');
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

    it('grows and slides only where motion is welcome', () => {
        render(<RunLanes lanes={projectLanes(T0)} now={T0} />);

        const classes = [...document.querySelectorAll('[data-block-id], [data-part="now"], [data-part="growing"]')]
            .flatMap((element) => [...element.classList])
            .filter((name) => /(^|:)(transition|animate|duration)/.test(name));

        expect(classes.length).toBeGreaterThan(0);
        expect(classes.filter((name) => !name.startsWith('motion-safe:'))).toEqual([]);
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
        expect(announcer).toHaveTextContent('Handoff from check-links to Sign-off: Notes that pass every check.');

        act(() => {
            vi.advanceTimersByTime(3_000);
        });

        expect(container.querySelectorAll('[data-lit]')).toHaveLength(0);
    });

    /* An inset ring, so a selected block keeps its own ring; the line pulses no fainter than 3:1. */
    it('lights a block with an inset ring that leaves a selected one its ring, and its line in the line colour', () => {
        const lanes = crewLanes(T0);
        const withoutSignOffHandoff = lanes.map((each) =>
            each.id === 'reviewer' ? { ...each, blocks: each.blocks.map((part) => ({ ...part, handoff: null })) } : each,
        );
        const { container, rerender } = render(<RunLanes lanes={withoutSignOffHandoff} now={T0} selectedId="sign-off" />);

        rerender(<RunLanes lanes={lanes} now={T0} selectedId="sign-off" />);

        const line = container.querySelector('[data-part="handoff"][data-to="sign-off"]')!;

        expect(blockOf('sign-off').className).toContain('inset-ring-info-line');
        expect(blockOf('sign-off').className).toContain('ring-primary');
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
        const { container, rerender } = render(<RunLanes lanes={given(false)} now={T0 + 60 * SECOND} />);

        rerender(<RunLanes lanes={given(true)} now={T0 + 60 * SECOND} />);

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
        expect(titles.filter((title) => BIDI.test(title))).toEqual([]);
        expect(blockOf('y').querySelector('.sr-only')!.textContent).toBe(
            '. Needs you. From 2:00:30 PM, still going, 30s. Handed work by Draft: notes. Asks: Publish?',
        );
    });

    it('keeps bidirectional controls out of what a screen reader hears of an arrival', () => {
        const given = (handoff: RunPart['handoff']) => [lane('a', block('x', 'done', 0, 30), block('y', 'running', 30, undefined, { handoff }))];
        const { container, rerender } = render(<RunLanes lanes={given(null)} now={T0 + 60 * SECOND} />);

        rerender(<RunLanes lanes={given({ from: 'x', text: `${RLO}notes` })} now={T0 + 60 * SECOND} />);

        expect(container.querySelector('[data-slot="run-lanes-announcer"]')!.textContent).toBe('Handoff from x to y: notes.');
    });
});

/* The focused block has an outline of its own, apart from a selected block's ring. */
describe('RunLanes focus', () => {
    it('outlines a focused block in the foreground’s colour, not a ring', () => {
        render(<RunLanes lanes={crewLanes(T0)} now={T0} selectedId="draft" />);

        const classes = blockOf('draft').className.split(' ');

        expect(classes).toEqual(
            expect.arrayContaining(['focus-visible:outline-2', 'focus-visible:outline-solid', 'focus-visible:outline-foreground', 'ring-primary']),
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

        await userEvent.click(screen.getByRole('button', { name: 'Reject Sign-off' }));

        expect(onAnswer).toHaveBeenLastCalledWith(lanes[3].blocks[0], 'reject', lanes[3]);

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
