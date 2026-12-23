import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clickClock } from '../../lib/runs/settled-click';
import type {
    RunSequence,
    RunStatus,
    SequenceFrame,
    SequenceMessage,
    SequenceParticipant,
    SequenceParticipantKind,
} from '../../lib/runs/types';
import { SequenceDiagram } from './sequence-diagram';
import { emptySequence, failedSequence, releaseSequence, waitingSequence } from './sequence-fixtures';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

const worker = (id: string, extra: Partial<SequenceParticipant> = {}): SequenceParticipant => ({
    id,
    name: id.charAt(0).toUpperCase() + id.slice(1),
    kind: 'worker',
    ...extra,
});

const message = (id: string, from: string, to: string, extra: Partial<SequenceMessage> = {}): SequenceMessage => ({
    id,
    from,
    to,
    label: id,
    ...extra,
});

/** A sequence of three workers, edit, verify and publish, with the messages given. */
const three = (...messages: SequenceMessage[]): RunSequence => ({
    participants: [worker('edit'), worker('verify'), worker('publish')],
    messages,
});

/** The row of the message `id`. */
const row = (id: string) => document.querySelector<HTMLElement>(`[data-message-id="${id}"]`)!;

/** The part named `part` of the row of the message `id`. */
const part = (id: string, name: string) => row(id).querySelector<HTMLElement>(`[data-part="${name}"]`);

/** The ids of the messages' rows, in the order drawn. */
const rowIds = () =>
    [...document.querySelectorAll<HTMLElement>('[data-message-id]')].map((element) => element.dataset.messageId);

/*
 | A pointer's click on a row's buttons counts only half a second after the
 | button appeared, as #26's run tree takes it. The guard's clock moves on a
 | second each time it is read, so the clicks here count; the guard's own
 | tests are in sequence-diagram-actions.test.tsx.
 */
beforeEach(() => {
    let ms = 0;

    vi.spyOn(clickClock, 'now').mockImplementation(() => (ms += 1_000));
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('SequenceDiagram columns', () => {
    it('heads a column for each participant, in the order given, with its name and caption', () => {
        render(<SequenceDiagram sequence={releaseSequence(T0)} now={T0} />);

        const heads = within(screen.getByRole('list', { name: 'Participants' })).getAllByRole('listitem');

        expect(heads.map((head) => head.dataset.participantId)).toEqual([
            'you',
            'collect',
            'draft',
            'edit',
            'verify',
            'check-spelling',
            'check-links',
            'check-style',
            'sign-off',
        ]);
        expect(heads[0]).toHaveTextContent('You');
        expect(heads[0]).toHaveTextContent('reviewer');
        expect(heads[1]).toHaveTextContent('Collect');
    });

    it('tells a screen reader what each participant is', () => {
        render(<SequenceDiagram sequence={waitingSequence(T0)} now={T0} />);

        const heads = within(screen.getByRole('list', { name: 'Participants' })).getAllByRole('listitem');

        expect(heads[0]).toHaveTextContent('You, a person, reviewer');
        expect(heads[1]).toHaveTextContent('Plan, a worker, stage');
        expect(heads[4]).toHaveTextContent('Docs build, outside the run, another run');
    });

    it('gives a participant’s description to a screen reader and on hover', () => {
        render(
            <SequenceDiagram
                sequence={{ participants: [worker('edit', { description: 'Edits the draft.' })], messages: [] }}
            />,
        );

        const head = within(screen.getByRole('list', { name: 'Participants' })).getByRole('listitem');

        expect(head).toHaveTextContent('Edit, a worker: Edits the draft.');
        /* A title that joins the name and the description sets each apart (U+2068 … U+2069), as #26's titles do. */
        expect(head.querySelector('[title]')).toHaveAttribute('title', '\u2068Edit\u2069\n\u2068Edits the draft.\u2069');
    });

    /*
     | A message naming someone left out of the participants still has its
     | two ends: one Unknown column, drawn dashed, that every such id shares,
     | while the words name each by its id.
     */
    it('adds one dashed Unknown column for the ids a message names that no participant has', () => {
        render(
            <SequenceDiagram
                sequence={{
                    participants: [worker('edit')],
                    messages: [message('a', 'edit', 'docs-build'), message('b', 'edit', 'other-run')],
                }}
            />,
        );

        const heads = within(screen.getByRole('list', { name: 'Participants' })).getAllByRole('listitem');

        expect(heads.map((head) => head.dataset.participantId)).toEqual(['edit', '']);
        expect(heads[1]).toHaveAttribute('data-implicit', 'true');
        expect(heads[1]).toHaveAttribute('data-role', 'unknown');
        expect(heads[1]).toHaveTextContent('Unknown');
        expect(row('b')).toHaveTextContent('Edit to other-run, call: b.');
    });

    /* The lifelines are one layer behind the rows, a line a column, not drawn again in every row. */
    it('draws a lifeline under each participant, behind every row', () => {
        render(<SequenceDiagram sequence={three(message('a', 'edit', 'verify'), message('b', 'verify', 'publish'))} />);

        const lifelines = document.querySelectorAll<HTMLElement>('[data-part="lifeline"]');

        expect([...lifelines].map((line) => line.style.gridColumn)).toEqual(['2', '3', '4']);
        expect(lifelines[0].querySelector('span')).toHaveClass('border-dashed');
        expect(lifelines[0].closest('[data-part="lifelines"]')).toHaveAttribute('aria-hidden', 'true');
        expect(row('a').querySelector('[data-part="lifeline"]')).toBeNull();
    });

    /*
     | Every column is at least 10rem, past a 4.5rem gutter of times, so a
     | diagram of many participants scrolls sideways in its own box.
     */
    it('keeps each column at least 10rem wide and scrolls a wide diagram sideways', () => {
        const { container } = render(<SequenceDiagram sequence={releaseSequence(T0)} now={T0} />);
        const scroller = container.querySelector<HTMLElement>('[data-slot="sequence-scroller"]')!;
        const canvas = scroller.firstElementChild as HTMLElement;

        expect(scroller).toHaveClass('overflow-x-auto');
        expect(canvas.style.minWidth).toBe('94.5rem');
        expect(row('collect-draft').style.gridTemplateColumns).toBe('4.5rem repeat(9, minmax(10rem, 1fr))');
    });
});

describe('SequenceDiagram messages', () => {
    it('draws a row for each message, in time order', () => {
        render(
            <SequenceDiagram
                sequence={three(
                    message('c', 'verify', 'publish', { at: at(30) }),
                    message('a', 'edit', 'verify', { at: at(10) }),
                    message('b', 'verify', 'edit', { at: at(20), kind: 'reply' }),
                )}
            />,
        );

        expect(rowIds()).toEqual(['a', 'b', 'c']);
        expect(within(screen.getByRole('list', { name: 'Messages' })).getAllByRole('listitem')).toHaveLength(3);
    });

    /*
     | The arrow runs from the middle of the sender's column to the middle of
     | the receiver's: across the columns it spans, less half a column at
     | each end.
     */
    it('runs each arrow between its sender’s and its receiver’s lifelines', () => {
        render(<SequenceDiagram sequence={three(message('a', 'edit', 'publish'), message('b', 'verify', 'edit'))} />);

        expect(part('a', 'message')!.style.gridColumn).toBe('2 / 5');
        expect(part('a', 'track')!.style.marginLeft).toBe('16.6667%');
        expect(part('a', 'track')!.style.marginRight).toBe('16.6667%');
        expect(part('b', 'message')!.style.gridColumn).toBe('2 / 4');
        expect(part('b', 'track')!.style.marginLeft).toBe('25%');
    });

    it('points each arrow at its receiver', () => {
        render(<SequenceDiagram sequence={three(message('a', 'edit', 'verify'), message('b', 'publish', 'edit'))} />);

        expect(part('a', 'arrowhead')).toHaveAttribute('data-direction', 'right');
        expect(part('b', 'arrowhead')).toHaveAttribute('data-direction', 'left');
    });

    it('draws a call solid and a reply dashed', () => {
        render(
            <SequenceDiagram
                sequence={three(
                    message('a', 'edit', 'verify', { kind: 'call' }),
                    message('b', 'verify', 'edit', { kind: 'reply', replyTo: 'a' }),
                    message('c', 'verify', 'publish'),
                )}
            />,
        );

        expect(row('a')).toHaveAttribute('data-kind', 'call');
        expect(part('a', 'line')).toHaveClass('border-solid');
        expect(row('b')).toHaveAttribute('data-kind', 'reply');
        expect(part('b', 'line')).toHaveClass('border-dashed');
        expect(row('c')).toHaveAttribute('data-kind', 'call');
    });

    it('labels each arrow, cut short in its row and given in full on hover', () => {
        render(<SequenceDiagram sequence={three(message('a', 'edit', 'verify', { label: 'Run every check on the draft' }))} />);

        const label = part('a', 'label')!;

        expect(label).toHaveTextContent('Run every check on the draft');
        expect(label).toHaveClass('truncate');
        expect(label).toHaveAttribute('title', 'Run every check on the draft');
    });

    /*
     | A failed message is crossed where it would have arrived, in the
     | destructive colour for lines and text (3:1 or more in both themes),
     | and badged Failed with its detail beside.
     */
    it('crosses a failed message at its receiver’s end', () => {
        render(<SequenceDiagram sequence={failedSequence(T0)} now={T0} />);

        expect(part('deploy', 'cross')).toBeInTheDocument();
        expect(part('deploy', 'arrowhead')).toBeNull();
        expect(part('deploy', 'line')).toHaveClass('border-destructive-foreground');
        expect(part('deploy', 'cross')).toHaveClass('text-destructive-foreground');
        expect(within(row('deploy')).getByText('Failed')).toBeInTheDocument();
        expect(part('deploy', 'detail')).toHaveTextContent('deploy.sh: command not found');
        expect(part('build-deploy', 'cross')).toBeNull();
    });

    /* Amber: the warning colour mixed with the foreground, for 3:1 on a light page (see the contrast tests). */
    it('draws a message waiting on a person amber, badged Needs you', () => {
        render(<SequenceDiagram sequence={waitingSequence(T0)} now={T0} />);

        const amber = 'color-mix(in_oklab,var(--warning)_70%,var(--foreground))';

        expect(part('review-ask', 'line')).toHaveClass(`border-[${amber}]`);
        expect(part('review-ask', 'arrowhead')).toHaveClass(`text-[${amber}]`);
        expect(within(row('review-ask')).getByText('Needs you')).toBeInTheDocument();
        expect(part('publish-wait', 'line')).not.toHaveClass(`border-[${amber}]`);
        expect(within(row('publish-wait')).getByText('Waiting')).toBeInTheDocument();
    });

    it('badges no message that is done, and shows no detail it lacks', () => {
        render(<SequenceDiagram sequence={three(message('a', 'edit', 'verify'))} />);

        expect(part('a', 'meta')).toBeNull();
    });

    it('draws a message sent to itself as a loop back to its own lifeline', () => {
        render(<SequenceDiagram sequence={three(message('a', 'verify', 'verify', { label: 'Rewrite' }))} />);

        expect(row('a')).toHaveAttribute('data-self', 'true');
        expect(part('a', 'message')!.style.gridColumn).toBe('3 / 4');
        expect(part('a', 'loop')).toBeInTheDocument();
        expect(part('a', 'arrowhead')).toHaveAttribute('data-direction', 'left');
        expect(part('a', 'arrowhead')).toHaveClass('text-foreground/60');
        expect(part('a', 'label')).toHaveTextContent('Rewrite');
    });

    /* Faint by a thin line and a muted label, not by opacity, so each stays 3:1 and 4.5:1. */
    it('mutes a message stopped or not started', () => {
        render(
            <SequenceDiagram
                sequence={three(
                    message('a', 'edit', 'verify', { status: 'stopped' }),
                    message('b', 'edit', 'verify', { status: 'not-started' }),
                    message('c', 'edit', 'verify'),
                )}
            />,
        );

        for (const id of ['a', 'b']) {
            expect(part(id, 'line')).toHaveClass('border-t');
            expect(part(id, 'line')).not.toHaveClass('border-t-2');
            expect(part(id, 'label')).toHaveClass('text-muted-foreground');
            expect(part(id, 'message')!.className).not.toMatch(/opacity-/);
        }

        expect(part('c', 'line')).toHaveClass('border-t-2');
        expect(part('c', 'label')).not.toHaveClass('text-muted-foreground');
    });

    it('says when there are no messages yet, still heading the participants', () => {
        render(<SequenceDiagram sequence={emptySequence()} />);

        expect(screen.getByText('No messages yet.')).toBeInTheDocument();
        expect(screen.queryByRole('list', { name: 'Messages' })).toBeNull();
        expect(within(screen.getByRole('list', { name: 'Participants' })).getAllByRole('listitem')).toHaveLength(2);
    });

    /*
     | A newer server may send a status, a participant's kind or a frame's
     | kind this library does not know, or a host a key of a plain object:
     | each is drawn plainly, by its own name, as the run tree draws an
     | unknown status, and nothing throws.
     */
    it('draws a status, a participant kind or a frame kind it does not know plainly, by its own name', () => {
        render(
            <SequenceDiagram
                sequence={{
                    participants: [
                        worker('edit'),
                        worker('bot', { kind: 'robot' as SequenceParticipantKind }),
                        worker('proto', { kind: '__proto__' as SequenceParticipantKind }),
                    ],
                    messages: [
                        message('a', 'edit', 'bot', {
                            label: 'Go',
                            at: at(0),
                            status: 'paused' as RunStatus,
                            frames: [{ id: 'b', kind: 'batch' as SequenceFrame['kind'], label: 'Nightly' }],
                        }),
                        message('b', 'bot', 'proto', { label: 'On', at: at(5), status: 'constructor' as RunStatus }),
                    ],
                }}
                timeZone="UTC"
            />,
        );

        const head = (id: string) => document.querySelector<HTMLElement>(`[data-participant-id="${id}"]`)!;

        expect(head('bot')).toHaveTextContent('Bot, robot');
        expect(head('proto')).toHaveTextContent('Proto, __proto__');
        expect(within(row('a')).getByText('paused')).toBeInTheDocument();
        expect(part('a', 'line')!.className).toContain('border-muted-foreground');
        expect(part('b', 'line')!.className).toContain('border-muted-foreground');
        expect(part('a', 'frame')!.querySelector('[data-part="frame-tab"]')).toHaveTextContent('batch · Nightly');
        expect(row('a')).toHaveTextContent('Edit to Bot, call: Go. 2:00:00 PM, at the start. paused. In a batch frame: Nightly.');
    });

    /*
     | Dark mode comes from theme.css's tokens: nothing names a colour of
     | Tailwind's own palette, which would not follow the theme.
     */
    it('draws only with the theme’s tokens', () => {
        const { container } = render(<SequenceDiagram sequence={releaseSequence(T0)} now={T0} />);
        const palette =
            /\b(?:bg|text|border|ring|from|to|via|fill|stroke)-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d/;

        expect(container.innerHTML).not.toMatch(palette);
    });
});

/*
 | Participants' names, captions and descriptions, messages' labels and
 | details and frames' labels are the host's text. A right-to-left override
 | in one must not reorder the words after it: each is isolated where it is
 | shown, and left out of titles, labels and what a screen reader hears.
 */
describe('SequenceDiagram text from the data', () => {
    const RLO = '\u202E';
    const BIDI = /[\u202A-\u202E\u2066-\u2069]/;
    const isolated = (element: HTMLElement) =>
        element.getAttribute('dir') === 'auto' && element.className.includes('[unicode-bidi:isolate]');

    it('isolates each text where it is shown, and keeps bidirectional controls out of titles and labels', () => {
        render(
            <SequenceDiagram
                sequence={{
                    participants: [
                        worker('edit', { name: `${RLO}Edit`, caption: `${RLO}stage`, description: `${RLO}Edits it.` }),
                        worker('verify'),
                    ],
                    messages: [
                        message('a', 'edit', 'verify', {
                            label: `${RLO}Run checks`,
                            detail: `${RLO}exit 1`,
                            status: 'failed',
                            at: at(0),
                            frames: [{ id: 'r', kind: 'retry', label: `${RLO}Twice` }],
                        }),
                    ],
                }}
                timeZone="UTC"
                onSteer={vi.fn()}
            />,
        );

        const shown = [`${RLO}Edit`, `${RLO}stage`, `${RLO}Run checks`, `${RLO}exit 1`, `${RLO}Twice`];

        expect(shown.flatMap((text) => screen.getAllByText(text)).every(isolated)).toBe(true);

        const titles = [...document.querySelectorAll('[title]')].map((element) => element.getAttribute('title') ?? '');
        /* The diagram's own isolates set the data apart in a joined title (see the data tests); the data's controls are left out. */
        const ours = (title: string) => title.replace(/\u2068([^\u2068\u2069]*)\u2069/g, '$1');

        expect(titles).toEqual(
            expect.arrayContaining(['\u2068Edit\u2069\n\u2068Edits it.\u2069', 'Run checks', 'exit 1', 'retry · \u2068Twice\u2069']),
        );
        expect(titles.map(ours).filter((title) => BIDI.test(title))).toEqual([]);
        expect(document.querySelector('[data-participant-id="edit"] .sr-only')).toHaveTextContent(
            'Edit, a worker, stage: Edits it.',
        );
        expect(document.querySelector('[data-participant-id="edit"] .sr-only')!.textContent).not.toMatch(BIDI);
        expect(row('a').querySelector(':scope > .sr-only')!.textContent).toBe(
            'Edit to Verify, call: Run checks. 2:00:00 PM, at the start. Failed: exit 1. In a retry: Twice.',
        );
        expect(screen.getByRole('button', { name: 'Retry Run checks' })).toBeInTheDocument();
    });
});

describe('SequenceDiagram times', () => {
    it('gives each row its time into the sequence, and the time of day on hover, in the zone given', () => {
        render(
            <SequenceDiagram
                timeZone="UTC"
                sequence={three(message('a', 'edit', 'verify', { at: at(0) }), message('b', 'verify', 'publish', { at: at(65) }))}
            />,
        );

        expect(part('a', 'time')).toHaveTextContent('0s');
        expect(part('b', 'time')).toHaveTextContent('+1m 05s');
        expect(part('b', 'time')).toHaveAttribute('title', '2:01:05 PM');
        expect(part('b', 'time')).toHaveAttribute('dateTime', '2026-12-22T14:01:05.000Z');
    });

    /* Lit as the run tree's lines are: in the info colour drawn for a line, its pulse no fainter than 3:1. */
    it('draws a running message’s line in the info line colour, pulsing no fainter than 3:1', () => {
        render(<SequenceDiagram sequence={three(message('a', 'edit', 'verify', { status: 'running', at: at(0) }))} now={T0 + 5_000} />);

        expect(part('a', 'line')!.className).toContain('border-info-line');
        expect(part('a', 'line')!.className).toContain('motion-safe:animate-lit-pulse');
        expect(part('a', 'line')!.className.split(' ')).not.toContain('motion-safe:animate-pulse');
        expect(part('a', 'arrowhead')!.getAttribute('class')).toContain('text-info-line');
    });

    it('leaves the time of a message that does not say when it was sent empty', () => {
        render(<SequenceDiagram sequence={three(message('a', 'edit', 'verify'))} />);

        expect(part('a', 'time')).toBeNull();
    });

    it('ticks how long a live message has gone on each second, and stops when nothing is live', () => {
        vi.useFakeTimers();
        vi.setSystemTime(T0 + 5_000);

        const { rerender } = render(
            <SequenceDiagram sequence={three(message('a', 'edit', 'verify', { at: at(1), status: 'running' }))} />,
        );

        expect(part('a', 'elapsed')).toHaveTextContent('4s');

        act(() => vi.advanceTimersByTime(3_000));

        expect(part('a', 'elapsed')).toHaveTextContent('7s');

        rerender(<SequenceDiagram sequence={three(message('a', 'edit', 'verify', { at: at(1), status: 'done' }))} />);

        expect(part('a', 'elapsed')).toBeNull();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('takes the app’s clock for now', () => {
        render(
            <SequenceDiagram
                now={T0 + 90_000}
                sequence={three(message('a', 'edit', 'verify', { at: at(30), status: 'waiting' }))}
            />,
        );

        expect(part('a', 'elapsed')).toHaveTextContent('1m 00s');
    });
});

describe('SequenceDiagram frames', () => {
    const par: SequenceFrame = { id: 'par', kind: 'parallel', label: 'Verify branches' };
    const loop: SequenceFrame = { id: 'loop', kind: 'loop', label: 'Until verify passes' };
    const frame = (id: string, frameId: string) =>
        row(id).querySelector<HTMLElement>(`[data-part="frame"][data-frame-id="${frameId}"]`);

    /*
     | A frame is drawn in pieces, one per row it holds: each piece draws the
     | frame's sides, the first its top and its tab, the last its bottom, so
     | together they make one box round the rows.
     */
    it('draws a frame round the rows that carry it, its tab on the first', () => {
        render(
            <SequenceDiagram
                sequence={three(
                    message('before', 'edit', 'verify'),
                    message('a', 'edit', 'verify', { frames: [par] }),
                    message('b', 'verify', 'publish', { frames: [par] }),
                    message('after', 'publish', 'edit'),
                )}
            />,
        );

        expect(frame('before', 'par')).toBeNull();
        expect(frame('a', 'par')).toHaveAttribute('data-opens', 'true');
        expect(frame('a', 'par')).toHaveClass('border-t');
        expect(frame('a', 'par')!.querySelector('[data-part="frame-tab"]')).toHaveTextContent('par · Verify branches');
        expect(frame('a', 'par')!.style.gridColumn).toBe('2 / 5');
        expect(frame('b', 'par')).toHaveAttribute('data-closes', 'true');
        expect(frame('b', 'par')).toHaveClass('border-b');
        expect(frame('b', 'par')!.querySelector('[data-part="frame-tab"]')).toBeNull();
        expect(frame('after', 'par')).toBeNull();
    });

    it('names a frame by its kind: par, loop or retry', () => {
        render(
            <SequenceDiagram
                sequence={three(
                    message('a', 'edit', 'verify', { frames: [loop] }),
                    message('b', 'edit', 'verify', { frames: [{ id: 'r', kind: 'retry' }] }),
                )}
            />,
        );

        expect(frame('a', 'loop')!.querySelector('[data-part="frame-tab"]')).toHaveTextContent('loop · Until verify passes');
        expect(frame('b', 'r')!.querySelector('[data-part="frame-tab"]')).toHaveTextContent(/^retry$/);
    });

    /*
     | Rows make room for the tabs of the frames that open on them, and for
     | the bottoms of those that close, so no tab sits on a label.
     */
    it('makes room above a row for each frame opening on it, and below for each closing', () => {
        render(
            <SequenceDiagram
                sequence={three(
                    message('a', 'edit', 'verify', { frames: [loop, par] }),
                    message('b', 'verify', 'publish', { frames: [loop, par] }),
                    message('c', 'publish', 'edit'),
                )}
            />,
        );

        expect(row('a').style.gridTemplateRows).toBe('3rem auto 0rem');
        expect(row('b').style.gridTemplateRows).toBe('0rem auto 1rem');
        expect(row('c').style.gridTemplateRows).toBe('0rem auto 0rem');
        expect(frame('a', 'loop')!.style.marginTop).toBe('0rem');
        expect(frame('a', 'par')!.style.marginTop).toBe('1.5rem');
        expect(frame('b', 'loop')!.style.marginBottom).toBe('0rem');
        expect(frame('b', 'par')!.style.marginBottom).toBe('0.5rem');
    });

    it('insets a frame inside another', () => {
        render(<SequenceDiagram sequence={three(message('a', 'edit', 'verify', { frames: [loop, par] }))} />);

        expect(frame('a', 'loop')).toHaveAttribute('data-depth', '0');
        expect(frame('a', 'loop')!.style.marginLeft).toBe('0.25rem');
        expect(frame('a', 'par')).toHaveAttribute('data-depth', '1');
        expect(frame('a', 'par')!.style.marginLeft).toBe('0.625rem');
    });

    it('hides the frames’ drawing from a screen reader, which hears them in each message', () => {
        render(<SequenceDiagram sequence={three(message('a', 'edit', 'verify', { frames: [par] }))} />);

        expect(frame('a', 'par')).toHaveAttribute('aria-hidden', 'true');
        expect(row('a')).toHaveTextContent('In parallel: Verify branches.');
    });
});

describe('SequenceDiagram for a screen reader', () => {
    /*
     | The list of messages is the diagram's text: each row says who sent
     | what to whom, a call or a reply, when, how it ended and the frames it
     | is in. The arrows, lines and lifelines are hidden from it.
     */
    it('says each message in words, in time order', () => {
        render(<SequenceDiagram sequence={failedSequence(T0)} now={T0} timeZone="UTC" />);

        const items = within(screen.getByRole('list', { name: 'Messages' })).getAllByRole('listitem');

        expect(items[1]).toHaveTextContent(
            'npm-test to Build, reply: exit 1. 1:55:30 PM, 1m 30s in, 1m 30s after its call. Failed: 2 tests failed. In a retry: Up to 2 attempts.',
        );
        expect(items[5]).toHaveTextContent(
            'Deploy to deploy.sh, call: ./deploy.sh. 1:57:04 PM, 3m 04s in. Failed: deploy.sh: command not found.',
        );
        expect(part('deploy', 'message')!.querySelector('[data-part="drawing"]')).toHaveAttribute('aria-hidden', 'true');
        expect(document.querySelector('[data-part="lifelines"]')).toHaveAttribute('aria-hidden', 'true');
        expect(part('deploy', 'time')).toHaveAttribute('aria-hidden', 'true');
    });

    it('names the diagram by the label given, or Sequence', () => {
        const { rerender } = render(<SequenceDiagram sequence={emptySequence()} />);

        expect(screen.getByRole('region', { name: 'Sequence' })).toBeInTheDocument();

        rerender(<SequenceDiagram sequence={emptySequence()} label="Release notes for 4.2" />);

        expect(screen.getByRole('region', { name: 'Release notes for 4.2' })).toBeInTheDocument();
    });

    /* A row that is not selectable is no tab stop: it takes focus only when focus is given back to it after an answer or a steer. */
    it('lets a keyboard reach the diagram to scroll it when its rows are not selectable', () => {
        render(<SequenceDiagram sequence={releaseSequence(T0)} now={T0} />);

        expect(screen.getByRole('region', { name: 'Sequence' })).toHaveAttribute('tabindex', '0');
        expect(row('collect-draft')).toHaveAttribute('tabindex', '-1');
        expect(screen.queryByRole('button')).toBeNull();
        expect(screen.queryByRole('listbox')).toBeNull();
    });
});

describe('SequenceDiagram selection', () => {
    const sequence = () =>
        three(
            message('a', 'edit', 'verify', { at: at(0) }),
            message('b', 'verify', 'publish', { at: at(10) }),
            message('c', 'publish', 'edit', { at: at(20) }),
        );
    /** The select button of the message `id`'s row. */
    const option = (id: string) => part(id, 'select')!;
    const options = () => [...document.querySelectorAll<HTMLElement>('[data-part="select"]')];

    /*
     | With onSelect, each row has a select button, its words as its name,
     | beside the row's own buttons: a row is not an option of a list box,
     | whose children ARIA gives no roles of their own.
     */
    it('gives each row a select button when the app passes onSelect', () => {
        render(<SequenceDiagram sequence={sequence()} onSelect={vi.fn()} timeZone="UTC" />);

        const list = screen.getByRole('list', { name: 'Messages' });

        expect(within(list).getAllByRole('button')).toHaveLength(3);
        expect(screen.queryByRole('listbox')).toBeNull();
        expect(screen.queryByRole('option')).toBeNull();
        expect(option('a')).toHaveAccessibleName('Edit to Verify, call: a. 2:00:00 PM, at the start. Done.');
        expect(option('a')).not.toHaveAttribute('aria-current');
        expect(screen.getByRole('region', { name: 'Sequence' })).not.toHaveAttribute('tabindex');
    });

    it('selects a row on click, through onSelect', async () => {
        const user = userEvent.setup();
        const onSelect = vi.fn();

        render(<SequenceDiagram sequence={sequence()} onSelect={onSelect} />);

        await user.click(part('b', 'label')!);

        expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }));
        expect(option('b')).toHaveAttribute('aria-current', 'true');
        expect(option('b')).toHaveFocus();
        expect(option('a')).not.toHaveAttribute('aria-current');
    });

    it('does not select a row when one of its buttons is pressed', async () => {
        const user = userEvent.setup();
        const onSelect = vi.fn();
        const onSteer = vi.fn();

        render(
            <SequenceDiagram
                sequence={three(message('a', 'edit', 'verify', { status: 'running' }))}
                onSelect={onSelect}
                onSteer={onSteer}
            />,
        );

        await user.click(screen.getByRole('button', { name: 'Stop a' }));

        expect(onSteer).toHaveBeenCalled();
        expect(onSelect).not.toHaveBeenCalled();
    });

    it('marks the row the app says is selected', () => {
        const { rerender } = render(<SequenceDiagram sequence={sequence()} onSelect={vi.fn()} selectedId="c" />);

        expect(option('c')).toHaveAttribute('aria-current', 'true');

        rerender(<SequenceDiagram sequence={sequence()} onSelect={vi.fn()} selectedId={null} />);

        expect(options().filter((element) => element.hasAttribute('aria-current'))).toEqual([]);
    });

    it('marks the row the app says is selected even when the app passes no onSelect', () => {
        render(<SequenceDiagram sequence={sequence()} selectedId="b" />);

        expect(row('b')).toHaveAttribute('aria-current', 'true');
        expect(row('b')).toHaveClass('outline-solid', 'outline-primary');
        expect(row('a')).not.toHaveAttribute('aria-current');
    });

    it('offers no selection when the app passes no onSelect', async () => {
        const user = userEvent.setup();

        render(<SequenceDiagram sequence={sequence()} />);

        await user.click(part('b', 'label')!);

        expect(options()).toEqual([]);
        expect(row('b')).not.toHaveAttribute('aria-current');
    });

    /*
     | The select buttons are one stop on the Tab key: the selected row's, or
     | the first, takes focus, and the arrow keys, Home and End move it.
     */
    it('is one tab stop, moved through with the arrow keys, Home and End', async () => {
        const user = userEvent.setup();

        render(<SequenceDiagram sequence={sequence()} onSelect={vi.fn()} />);

        expect(options().map((element) => element.tabIndex)).toEqual([0, -1, -1]);

        await user.tab();
        expect(option('a')).toHaveFocus();

        await user.keyboard('{ArrowDown}');
        expect(option('b')).toHaveFocus();
        expect(options().map((element) => element.tabIndex)).toEqual([-1, 0, -1]);

        await user.keyboard('{End}');
        expect(option('c')).toHaveFocus();

        await user.keyboard('{ArrowDown}');
        expect(option('c')).toHaveFocus();

        await user.keyboard('{Home}');
        expect(option('a')).toHaveFocus();

        await user.keyboard('{ArrowUp}');
        expect(option('a')).toHaveFocus();
    });

    /*
     | The run tree's focus outline, not a ring: inside the row, 4px in, clear
     | of the selected row's outline of the primary colour outside it (#26's C4).
     */
    it('outlines a focused row and the region in the foreground’s colour, a row’s inside it', () => {
        const outlined = (element: HTMLElement) =>
            ['focus-visible:outline-2', 'focus-visible:outline-solid', 'focus-visible:outline-foreground'].every((name) =>
                element.className.split(' ').includes(name),
            ) && !/focus-visible:ring/.test(element.className);
        const { rerender } = render(<SequenceDiagram sequence={releaseSequence(T0)} now={T0} onSelect={vi.fn()} selectedId="collect-draft" />);

        expect(outlined(option('collect-draft'))).toBe(true);
        expect(option('collect-draft').className).toContain('focus-visible:-outline-offset-4');
        expect(row('collect-draft')).toHaveClass('outline-solid', '[outline-width:2px]', 'outline-primary');

        rerender(<SequenceDiagram sequence={releaseSequence(T0)} now={T0} />);

        expect(outlined(row('collect-draft'))).toBe(true);
        expect(outlined(screen.getByRole('region', { name: 'Sequence' }))).toBe(true);
    });

    it('starts the tab stop on the row selected', () => {
        render(<SequenceDiagram sequence={sequence()} onSelect={vi.fn()} selectedId="b" />);

        expect(options().map((element) => element.tabIndex)).toEqual([-1, 0, -1]);
    });

    it('selects the focused row with Enter or Space', async () => {
        const user = userEvent.setup();
        const onSelect = vi.fn();

        render(<SequenceDiagram sequence={sequence()} onSelect={onSelect} />);

        await user.tab();
        await user.keyboard('{ArrowDown}{Enter}');
        expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'b' }));

        await user.keyboard('{ArrowDown} ');
        expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'c' }));
    });

    it('leaves a key pressed on a row’s button to the button', async () => {
        const user = userEvent.setup();
        const onSelect = vi.fn();
        const onSteer = vi.fn();

        render(
            <SequenceDiagram
                sequence={three(message('a', 'edit', 'verify', { status: 'failed' }), message('b', 'edit', 'verify'))}
                onSelect={onSelect}
                onSteer={onSteer}
            />,
        );

        act(() => screen.getByRole('button', { name: 'Retry a' }).focus());
        await user.keyboard('{ArrowDown}{Enter}');

        /* The retry sent, the button says so while it waits on the host. */
        expect(screen.getByRole('button', { name: 'Retrying a…' })).toHaveFocus();
        expect(onSteer).toHaveBeenCalledTimes(1);
        expect(onSelect).not.toHaveBeenCalled();
    });
});

describe('SequenceDiagram answers and steering', () => {
    it('shows no answer or steering buttons unless the app passes their callbacks', () => {
        render(<SequenceDiagram sequence={waitingSequence(T0)} now={T0} />);

        expect(screen.queryByRole('button')).toBeNull();
    });

    it('answers a message waiting on a person through onAnswer', async () => {
        const user = userEvent.setup();
        const onAnswer = vi.fn();

        const { rerender } = render(<SequenceDiagram sequence={waitingSequence(T0)} now={T0} onAnswer={onAnswer} />);

        await user.click(screen.getByRole('button', { name: 'Approve Approve the plan?' }));
        expect(onAnswer).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'review-ask' }), 'approve');

        /* A gate takes one answer until the host says it was not taken. */
        rerender(<SequenceDiagram sequence={waitingSequence(T0)} now={T0} onAnswer={onAnswer} answerError="Try again" />);
        await user.click(screen.getByRole('button', { name: 'Reject Approve the plan?' }));
        expect(onAnswer).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'review-ask' }), 'reject');

        expect(within(row('publish-wait')).queryByRole('button')).toBeNull();
    });

    it('stops a live message and retries a failed or stopped one through onSteer', async () => {
        const user = userEvent.setup();
        const onSteer = vi.fn();

        render(
            <SequenceDiagram
                sequence={three(
                    message('live', 'edit', 'verify', { status: 'running' }),
                    message('broken', 'edit', 'verify', { status: 'failed' }),
                    message('halted', 'edit', 'verify', { status: 'stopped' }),
                    message('finished', 'edit', 'verify'),
                )}
                onSteer={onSteer}
            />,
        );

        await user.click(screen.getByRole('button', { name: 'Stop live' }));
        expect(onSteer).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'live' }), { type: 'stop' });

        await user.click(screen.getByRole('button', { name: 'Retry broken' }));
        expect(onSteer).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'broken' }), { type: 'retry' });

        expect(screen.getByRole('button', { name: 'Retry halted' })).toBeInTheDocument();
        expect(within(row('finished')).queryByRole('button')).toBeNull();
    });

    /*
     | When a message moves on from live to failed, its Stop becomes a Retry
     | in a new button, so a second press of the key that stopped it does not
     | retry it.
     */
    it('keys Stop and Retry apart', () => {
        const onSteer = vi.fn();
        const { rerender } = render(
            <SequenceDiagram sequence={three(message('a', 'edit', 'verify', { status: 'running' }))} onSteer={onSteer} />,
        );
        const stop = screen.getByRole('button', { name: 'Stop a' });

        rerender(<SequenceDiagram sequence={three(message('a', 'edit', 'verify', { status: 'failed' }))} onSteer={onSteer} />);

        expect(screen.getByRole('button', { name: 'Retry a' })).not.toBe(stop);
    });
});

describe('SequenceDiagram legend', () => {
    it('keys the lines: a call, a reply, a running one, a failure, a wait on a person and a faint one', () => {
        const { container } = render(<SequenceDiagram sequence={releaseSequence(T0)} now={T0} />);
        const legend = container.querySelector('[data-slot="sequence-legend"]')!;

        expect(legend).toHaveTextContent('Call');
        expect(legend).toHaveTextContent('Reply');
        expect(legend).toHaveTextContent('Failed');
        expect(legend).toHaveTextContent('Needs you');
        expect(legend).toHaveTextContent('Running');
        expect(legend).toHaveTextContent('Stopped or not started');
        expect(legend).toHaveAttribute('aria-hidden', 'true');
    });
});
