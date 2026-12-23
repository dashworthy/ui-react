import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RUN_STATUSES, statusLabel } from '../../lib/runs/status';
import type { RunStatus, RunTimelineStep } from '../../lib/runs/types';
import { notStartedRun } from './run-fixtures';
import { RunTimeline } from './run-timeline';
import {
    deployTimeline,
    everyStatusTimeline,
    finishedTimeline,
    longTimeline,
    releaseTimeline,
} from './run-timeline-fixtures';

/** 2 PM UTC on Tuesday, December 22nd 2026. */
const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

const node = (id: string, status: RunStatus, extra: Partial<RunTimelineStep> = {}): RunTimelineStep => ({
    id,
    name: id,
    status,
    ...extra,
});

const run = (children: RunTimelineStep[], extra: Partial<RunTimelineStep> = {}) =>
    node('Run 81', 'running', { start: at(0), children, ...extra });

/** The list item of the step with `id`. */
const step = (id: string) => {
    const found = document.querySelector<HTMLElement>(`[data-step-id="${CSS.escape(id)}"]`);

    if (!found) {
        throw new Error(`No step ${id}`);
    }

    return found;
};

const queryStep = (id: string) => document.querySelector<HTMLElement>(`[data-step-id="${CSS.escape(id)}"]`);

/** The ids of the steps directly in `list`, in order. */
const idsIn = (list: HTMLElement) =>
    [...list.querySelectorAll<HTMLElement>(':scope > li')].map((item) => item.dataset.stepId);

const timeline = () => screen.getByRole('list', { name: 'Run 81' });

/** A step's own part named `part`, not one of the steps under it. */
const partOf = (id: string, part: string) => {
    const owner = step(id);

    return [...owner.querySelectorAll<HTMLElement>(`[data-part="${part}"]`)].find(
        (element) => element.closest('[data-step-id]') === owner,
    );
};

const announcer = () => document.querySelector<HTMLElement>('[data-slot="run-timeline-announcer"]')!;

afterEach(() => {
    vi.useRealTimers();
});

describe('RunTimeline order', () => {
    it('lists the run’s steps in an ordered list named for the run, in the order they started', () => {
        render(
            <RunTimeline
                run={run([
                    node('test', 'running', { start: at(30) }),
                    node('deploy', 'not-started'),
                    node('build', 'done', { start: at(0), end: at(30) }),
                ])}
                now={T0 + 60_000}
            />,
        );

        expect(timeline().tagName).toBe('OL');
        expect(idsIn(timeline())).toEqual(['build', 'test', 'deploy']);
    });

    it('orders the steps under a step by start as well', () => {
        render(
            <RunTimeline
                run={run([
                    node('verify', 'running', {
                        start: at(0),
                        children: [
                            node('style', 'running', { start: at(9) }),
                            node('links', 'done', { start: at(2), end: at(5) }),
                        ],
                    }),
                ])}
                now={T0 + 60_000}
            />,
        );

        const branches = within(step('verify')).getByRole('list', { name: 'Sub-steps of verify' });

        expect(idsIn(branches)).toEqual(['links', 'style']);
    });

    it('takes a run tree’s run as it is', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(idsIn(screen.getByRole('list', { name: 'Release notes for 4.2' }))).toEqual([
            'collect',
            'draft',
            'edit-1',
            'verify-1',
            'edit-2',
            'verify-2',
            'sign-off',
        ]);
    });

    it('takes its name from the label given', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} label="What run 81 did" />);

        expect(screen.getByRole('list', { name: 'What run 81 did' })).toBeInTheDocument();
    });
});

describe('RunTimeline steps', () => {
    it('shows a step’s name, what it is, who ran it and its outcome', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        const collect = step('collect');

        expect(within(collect).getByText('Collect')).toBeInTheDocument();
        expect(within(collect).getByText('stage')).toBeInTheDocument();
        expect(partOf('collect', 'by')).toHaveTextContent('by collector, a worker, Claude Code');
        expect(partOf('collect', 'outcome')).toHaveTextContent('Listed 23 merged changes');
    });

    /* 13 minutes ago is 1:47 PM; the run started then. */
    it('shows when a step started, how long ago and at what time in the zone given', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} timeZone="America/New_York" />);

        const started = partOf('collect', 'started')!;

        expect(started).toHaveTextContent('13m ago · 8:47:00 AM');
        expect(started.querySelector('time')).toHaveAttribute('dateTime', new Date(T0 - 780_000).toISOString());
    });

    it('puts the date before a start on another day than today', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0 + 2 * 86_400_000} timeZone="UTC" />);

        expect(partOf('collect', 'started')).toHaveTextContent('2d ago · Dec 22, 1:47:00 PM');
    });

    it('shows how long a step took, and the whole of a step with steps under it', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(partOf('collect', 'duration')).toHaveTextContent('1m 12s');
        expect(partOf('draft', 'duration')).toHaveTextContent('5m 38s');
    });

    it('shows a failed step’s message in place of its outcome', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(partOf('check-links-1', 'failure')).toHaveTextContent(
            'Exit code 1. These links answered 404: /docs/api/export, /docs/api/import, /blog/4-1.',
        );
        expect(partOf('check-links-1', 'outcome')).toBeUndefined();
    });

    it('shows the handoff a step was given, and from which step', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(partOf('edit-1', 'handoff')).toHaveTextContent('From Draft: A first draft, ready to edit');
    });

    it('leaves out what a step does not carry', () => {
        render(<RunTimeline run={run([node('deploy', 'not-started')])} now={T0} />);

        expect(partOf('deploy', 'by')).toBeUndefined();
        expect(partOf('deploy', 'started')).toBeUndefined();
        expect(partOf('deploy', 'duration')).toBeUndefined();
        expect(partOf('deploy', 'outcome')).toBeUndefined();
    });
});

describe('RunTimeline statuses', () => {
    const ICONS: Record<RunStatus, string> = {
        'not-started': 'lucide-circle-dashed',
        running: 'lucide-loader-circle',
        'needs-person': 'lucide-hand',
        waiting: 'lucide-hourglass',
        done: 'lucide-circle-check',
        failed: 'lucide-circle-x',
        stopped: 'lucide-circle-slash',
    };

    /* Colour is never the only sign: each status has its icon on the marker, and its name in words. */
    it.each(RUN_STATUSES.map((status) => [status]))('marks a %s step with its icon and its name', (status) => {
        render(<RunTimeline run={everyStatusTimeline(T0)} now={T0} />);

        const marker = partOf(status, 'marker')!;

        expect(step(status)).toHaveAttribute('data-status', status);
        expect(marker).toHaveAttribute('data-status', status);
        expect(marker.querySelector('svg')).toHaveClass(ICONS[status]);
        expect(marker).toHaveAttribute('aria-hidden', 'true');
        expect(partOf(status, 'status')).toHaveTextContent(statusLabel(status));
    });

    it('covers every status the run model has', () => {
        render(<RunTimeline run={everyStatusTimeline(T0)} now={T0} />);

        expect(idsIn(screen.getByRole('list', { name: 'Release notes for 4.3' })).sort()).toEqual(
            [...RUN_STATUSES].sort(),
        );
    });

    it('marks a muted step’s marker dashed, as the run tree does', () => {
        render(<RunTimeline run={everyStatusTimeline(T0)} now={T0} />);

        expect(partOf('not-started', 'marker')).toHaveClass('border-dashed');
        expect(partOf('stopped', 'marker')).toHaveClass('border-dashed');
        expect(partOf('done', 'marker')).not.toHaveClass('border-dashed');
    });
});

describe('RunTimeline clock', () => {
    it('ticks a running step’s time each second, and holds a finished one', () => {
        vi.useFakeTimers();
        vi.setSystemTime(T0 + 5_000);

        render(
            <RunTimeline
                run={run([
                    node('build', 'done', { start: at(0), end: at(2) }),
                    node('test', 'running', { start: at(2) }),
                ])}
            />,
        );

        expect(partOf('test', 'duration')).toHaveTextContent('3s');
        expect(partOf('test', 'duration')).toHaveAttribute('data-live', 'true');
        expect(partOf('build', 'duration')).toHaveTextContent('2s');

        act(() => vi.advanceTimersByTime(3_000));

        expect(partOf('test', 'duration')).toHaveTextContent('6s');
        expect(partOf('build', 'duration')).toHaveTextContent('2s');
        expect(partOf('test', 'started')).toHaveTextContent('6s ago');
    });

    /* A clock read out each second would drown everything else a screen reader says. */
    it('keeps its clocks out of any live region, and announces nothing as they tick', () => {
        vi.useFakeTimers();
        vi.setSystemTime(T0 + 5_000);

        render(<RunTimeline run={run([node('test', 'running', { start: at(2) })])} />);

        const clock = partOf('test', 'duration')!;

        expect(clock.closest('[aria-live]:not([aria-live="off"])')).toBeNull();
        expect(announcer()).toHaveTextContent('');

        act(() => vi.advanceTimersByTime(5_000));

        expect(clock).toHaveTextContent('8s');
        expect(announcer()).toHaveTextContent('');
    });

    it('uses the app’s clock when it passes one, and does not tick', () => {
        vi.useFakeTimers();
        vi.setSystemTime(T0 + 999_000);

        render(<RunTimeline run={run([node('test', 'running', { start: at(0) })])} now={T0 + 10_000} />);

        act(() => vi.advanceTimersByTime(3_000));

        expect(partOf('test', 'duration')).toHaveTextContent('10s');
    });

    /* A finished run's times stand still, but how long ago its steps started keeps moving. */
    it('moves a finished run’s times ago on every half minute, without ticking each second', () => {
        vi.useFakeTimers();
        vi.setSystemTime(T0 + 50_000);

        render(<RunTimeline run={run([node('build', 'done', { start: at(0), end: at(2) })], { status: 'done', end: at(2) })} />);

        expect(partOf('build', 'started')).toHaveTextContent('50s ago');

        act(() => vi.advanceTimersByTime(29_000));

        expect(partOf('build', 'started')).toHaveTextContent('50s ago');

        act(() => vi.advanceTimersByTime(1_000));

        expect(partOf('build', 'started')).toHaveTextContent('1m ago');
    });
});

describe('RunTimeline connectors', () => {
    /* Solid where the run has gone on, dashed where it has yet to. */
    it('shows whether the run has passed each step', () => {
        render(
            <RunTimeline
                run={run([
                    node('build', 'done', { start: at(0), end: at(10) }),
                    node('test', 'running', { start: at(10) }),
                    node('deploy', 'not-started'),
                    node('announce', 'not-started'),
                ])}
                now={T0 + 60_000}
            />,
        );

        const passed = (id: string) => partOf(id, 'connector')?.dataset.passed;

        expect(passed('build')).toBe('true');
        expect(passed('test')).toBe('false');
        expect(passed('deploy')).toBe('false');
        expect(partOf('announce', 'connector')).toBeUndefined();
        expect(partOf('build', 'connector')).toHaveClass('border-solid');
        expect(partOf('test', 'connector')).toHaveClass('border-dashed');
    });

    it('runs the last step’s connector on to the run’s end once it has ended', () => {
        render(<RunTimeline run={finishedTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(partOf('publish', 'connector')?.dataset.passed).toBe('true');
        expect(document.querySelector('[data-part="end"]')).toHaveTextContent('Done · ended 3m ago · 1:56:10 PM');
    });

    it('draws no end while the run is under way', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} />);

        expect(document.querySelector('[data-part="end"]')).toBeNull();
        expect(partOf('sign-off', 'connector')).toBeUndefined();
    });
});

describe('RunTimeline gates', () => {
    it('marks a gate still waiting, with its question', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} />);

        const gate = partOf('sign-off', 'gate')!;

        expect(gate).toHaveAttribute('data-waiting', 'true');
        expect(gate).toHaveTextContent('Waiting for an answer');
        expect(gate).toHaveTextContent('Publish the release notes for 4.2 to the changelog?');
        expect(within(gate).queryByRole('button')).toBeNull();
    });

    it('answers a waiting gate through the app, when it passes onAnswer', async () => {
        const onAnswer = vi.fn();

        render(<RunTimeline run={releaseTimeline(T0)} now={T0} onAnswer={onAnswer} />);

        await userEvent.click(screen.getByRole('button', { name: 'Approve Sign-off' }));
        await userEvent.click(screen.getByRole('button', { name: 'Reject Sign-off' }));

        expect(onAnswer.mock.calls.map(([gate, answer]) => [gate.id, answer])).toEqual([
            ['sign-off', 'approve'],
            ['sign-off', 'reject'],
        ]);
    });

    /* The buttons go with the wait they answered, so focus goes back to the step rather than to the page. */
    it('gives focus back to the step once an answer moves its gate on', async () => {
        const waiting = releaseTimeline(T0);
        const { rerender } = render(<RunTimeline run={waiting} now={T0} onAnswer={() => {}} />);

        await userEvent.click(screen.getByRole('button', { name: 'Approve Sign-off' }));

        rerender(
            <RunTimeline
                run={{
                    ...waiting,
                    children: waiting.children!.map((child) =>
                        child.id === 'sign-off' ? { ...child, status: 'done' as const, gate: { answer: 'approve' as const } } : child,
                    ),
                }}
                now={T0}
                onAnswer={() => {}}
            />,
        );

        expect(step('sign-off')).toHaveFocus();
    });

    it('shows an answered gate’s question, answer, who answered, when and why', () => {
        render(<RunTimeline run={finishedTimeline(T0)} now={T0} timeZone="UTC" />);

        const gate = partOf('sign-off', 'gate')!;

        expect(gate).not.toHaveAttribute('data-waiting');
        expect(within(gate).getByText('Approved')).toBeInTheDocument();
        expect(gate).toHaveTextContent('by Release lead');
        expect(gate).toHaveTextContent('4m ago · 1:56:00 PM');
        expect(gate).toHaveTextContent('Publish the release notes for 4.2 to the changelog?');
        expect(gate).toHaveTextContent('Reads well. The dead links are gone.');
    });

    it('shows a rejection as one', () => {
        render(
            <RunTimeline
                run={run([
                    node('sign-off', 'failed', {
                        start: at(0),
                        end: at(5),
                        gate: { question: 'Ship it?', answer: 'reject', by: 'Sam' },
                    }),
                ])}
                now={T0 + 10_000}
            />,
        );

        expect(within(partOf('sign-off', 'gate')!).getByText('Rejected')).toBeInTheDocument();
        expect(partOf('sign-off', 'gate')).toHaveTextContent('by Sam');
    });

    it('says what a gate not reached yet will ask', () => {
        render(<RunTimeline run={deployTimeline(T0)} now={T0} />);

        expect(partOf('approve-deploy', 'gate')).toHaveTextContent('Will ask: Deploy 4.2 to staging now?');
        expect(partOf('approve-deploy', 'gate')).not.toHaveAttribute('data-waiting');
    });
});

describe('RunTimeline attempts', () => {
    it('says which attempt a step is on, out of how many', () => {
        render(<RunTimeline run={deployTimeline(T0)} now={T0} />);

        expect(partOf('test', 'attempt')).toHaveTextContent('Attempt 3 of 3');
    });

    it('keeps the earlier attempts folded under their step, a button away', async () => {
        render(<RunTimeline run={deployTimeline(T0)} now={T0} />);

        const button = screen.getByRole('button', { name: '2 earlier attempts of Test' });

        expect(button).toHaveAttribute('aria-expanded', 'false');
        expect(queryStep('test#1')).toBeNull();

        await userEvent.click(button);

        expect(button).toHaveAttribute('aria-expanded', 'true');

        const attempts = screen.getByRole('list', { name: 'Earlier attempts of Test' });

        expect(button).toHaveAttribute('aria-controls', attempts.id);
        expect(idsIn(attempts)).toEqual(['test#1', 'test#2']);
        expect(within(step('test#1')).getByText('Attempt 1')).toBeInTheDocument();
        expect(partOf('test#1', 'failure')).toHaveTextContent('2 tests failed: export.spec.ts, import.spec.ts.');

        await userEvent.click(button);

        expect(queryStep('test#1')).toBeNull();
    });
});

describe('RunTimeline nesting', () => {
    it('folds a finished branch’s steps under a button, and unfolds them on a click', async () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} />);

        const button = screen.getByRole('button', { name: '2 sub-steps of Draft' });

        expect(button).toHaveAttribute('aria-expanded', 'false');
        expect(queryStep('outline')).toBeNull();

        await userEvent.click(button);

        expect(button).toHaveAttribute('aria-expanded', 'true');
        expect(idsIn(screen.getByRole('list', { name: 'Sub-steps of Draft' }))).toEqual(['outline', 'write']);
    });

    it('opens a failed branch, and a running one, at first', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} />);

        const [first, second] = screen.getAllByRole('button', { name: '3 parallel branches of Verify' });

        expect(first).toHaveAttribute('aria-expanded', 'true');
        expect(step('check-links-1')).toBeInTheDocument();
        expect(second).toHaveAttribute('aria-expanded', 'false');
    });

    it('opens a child run under way', () => {
        render(<RunTimeline run={deployTimeline(T0)} now={T0} />);

        expect(screen.getByRole('button', { name: '3 sub-steps of Run 82: backfill the schema' })).toHaveAttribute(
            'aria-expanded',
            'true',
        );
        expect(step('backfill-invoices')).toBeInTheDocument();
    });

    it('opens the branches the app names at first, too', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} defaultExpanded={['draft']} />);

        expect(step('outline')).toBeInTheDocument();
    });

    it('opens a branch when it starts running, but not again once the reader has closed it', async () => {
        const first = run([node('build', 'done', { start: at(0), children: [node('compile', 'not-started')] })]);
        const running = run([node('build', 'running', { start: at(0), children: [node('compile', 'running', { start: at(1) })] })]);
        const { rerender } = render(<RunTimeline run={first} now={T0 + 5_000} />);

        expect(queryStep('compile')).toBeNull();

        rerender(<RunTimeline run={running} now={T0 + 6_000} />);

        expect(step('compile')).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: '1 sub-step of build' }));
        rerender(<RunTimeline run={{ ...running }} now={T0 + 7_000} />);

        expect(queryStep('compile')).toBeNull();
    });
});

describe('RunTimeline live updates', () => {
    it('appends a new step and keeps what the reader opened and closed', async () => {
        const before = releaseTimeline(T0);
        const { rerender } = render(<RunTimeline run={before} now={T0} />);

        await userEvent.click(screen.getByRole('button', { name: '2 sub-steps of Draft' }));
        await userEvent.click(screen.getAllByRole('button', { name: '3 parallel branches of Verify' })[0]);

        const after: RunTimelineStep = {
            ...before,
            status: 'running',
            children: [
                ...before.children!.map((child) =>
                    child.id === 'sign-off'
                        ? { ...child, status: 'done' as const, end: at(5), gate: { answer: 'approve' as const, by: 'Release lead' } }
                        : child,
                ),
                node('publish', 'running', { name: 'Publish', start: at(5) }),
            ],
        };

        rerender(<RunTimeline run={after} now={T0 + 10_000} />);

        expect(idsIn(screen.getByRole('list', { name: 'Release notes for 4.2' })).at(-1)).toBe('publish');
        expect(step('outline')).toBeInTheDocument();
        expect(queryStep('check-links-1')).toBeNull();
        expect(announcer()).toHaveTextContent('Sign-off: Approved by Release lead. Publish: Running.');
    });

    it('announces a step’s change of status politely', () => {
        const { rerender } = render(<RunTimeline run={run([node('test', 'running', { start: at(0) })])} now={T0} />);

        expect(announcer()).toHaveAttribute('aria-live', 'polite');
        expect(announcer()).toHaveTextContent('');

        rerender(<RunTimeline run={run([node('test', 'failed', { start: at(0), end: at(3) })])} now={T0} />);

        expect(announcer()).toHaveTextContent('test: Failed.');
    });

    it('announces nothing when a run first loads', () => {
        const { rerender } = render(<RunTimeline run={null} loading now={T0} />);

        rerender(<RunTimeline run={releaseTimeline(T0)} now={T0} />);

        expect(announcer()).toHaveTextContent('');
    });
});

describe('RunTimeline motion', () => {
    /*
     | Every animation is under motion-safe, so a reader who asks for reduced
     | motion gets none: no spinning marker, no fading in of a new step.
     */
    it('animates only where motion is welcome', async () => {
        const { rerender, container } = render(<RunTimeline run={deployTimeline(T0)} now={T0} />);

        rerender(
            <RunTimeline
                run={{ ...deployTimeline(T0), children: [...deployTimeline(T0).children!, node('late', 'running', { start: at(1) })] }}
                now={T0}
            />,
        );
        await userEvent.click(screen.getByRole('button', { name: '2 earlier attempts of Test' }));

        const classes = [...container.querySelectorAll('*')].flatMap((element) =>
            [...element.classList].filter((name) => /(^|:)(animate-|transition-transform)/.test(name)),
        );

        expect(classes.length).toBeGreaterThan(0);
        expect(classes.filter((name) => !name.startsWith('motion-safe:'))).toEqual([]);
        expect(partOf('late', 'marker')!.querySelector('svg')).toHaveClass('motion-safe:animate-spin');
        expect(step('late')).toHaveClass('motion-safe:animate-in');
    });

    it('holds the loading skeleton still for a reader who asks for reduced motion', () => {
        const { container } = render(<RunTimeline run={null} loading />);
        const pulsing = [...container.querySelectorAll('.animate-pulse')];

        expect(pulsing.length).toBeGreaterThan(0);
        pulsing.forEach((shape) => expect(shape).toHaveClass('motion-reduce:animate-none'));
    });

    it('does not fade in the steps there at first', () => {
        render(<RunTimeline run={deployTimeline(T0)} now={T0} />);

        expect(step('build')).not.toHaveClass('motion-safe:animate-in');
    });
});

describe('RunTimeline selection', () => {
    it('selects a step from its name, and marks it current', async () => {
        const onSelect = vi.fn();

        render(<RunTimeline run={releaseTimeline(T0)} now={T0} onSelect={onSelect} />);

        const name = within(step('collect')).getByRole('button', { name: 'Collect' });

        await userEvent.click(name);

        expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'collect' }));
        expect(name).toHaveAttribute('aria-pressed', 'true');
        expect(step('collect')).toHaveAttribute('aria-current', 'true');
    });

    it('selects a step from a click anywhere on it, but not on its buttons', async () => {
        const onSelect = vi.fn();

        render(<RunTimeline run={releaseTimeline(T0)} now={T0} onSelect={onSelect} />);

        await userEvent.click(partOf('collect', 'outcome')!);
        await userEvent.click(screen.getByRole('button', { name: '2 sub-steps of Draft' }));

        expect(onSelect.mock.calls.map(([selected]) => selected.id)).toEqual(['collect']);
    });

    it('selects a sub-step and an earlier attempt too', async () => {
        const onSelect = vi.fn();

        render(<RunTimeline run={deployTimeline(T0)} now={T0} onSelect={onSelect} />);

        await userEvent.click(screen.getByRole('button', { name: '2 earlier attempts of Test' }));
        await userEvent.click(within(step('test#2')).getByRole('button', { name: 'Attempt 2' }));
        await userEvent.click(within(step('backfill-orders')).getByRole('button', { name: 'Backfill orders' }));

        expect(onSelect.mock.calls.map(([selected]) => selected.id)).toEqual(['test#2', 'backfill-orders']);
    });

    it('marks the step the app names, and names are plain text without onSelect', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} selectedId="edit-1" />);

        expect(step('edit-1')).toHaveAttribute('aria-current', 'true');
        expect(within(step('collect')).queryByRole('button', { name: 'Collect' })).toBeNull();
    });

    it('moves between the steps’ names with the arrow keys, Home and End', async () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} onSelect={() => {}} />);

        const name = (id: string, text: string) => within(step(id)).getByRole('button', { name: text });

        act(() => name('collect', 'Collect').focus());
        await userEvent.keyboard('{ArrowDown}');
        expect(name('draft', 'Draft')).toHaveFocus();

        await userEvent.keyboard('{End}');
        expect(name('sign-off', 'Sign-off')).toHaveFocus();

        await userEvent.keyboard('{ArrowUp}');
        expect(name('verify-2', 'Verify')).toHaveFocus();

        await userEvent.keyboard('{Home}');
        expect(name('collect', 'Collect')).toHaveFocus();
    });

    it('steers a step through the app: Stop while it runs, Retry once it failed', async () => {
        const onSteer = vi.fn();

        render(<RunTimeline run={everyStatusTimeline(T0)} now={T0} onSteer={onSteer} />);

        await userEvent.click(screen.getByRole('button', { name: 'Stop Verify' }));
        await userEvent.click(screen.getByRole('button', { name: 'Retry Draft' }));

        expect(onSteer.mock.calls.map(([steered, steer]) => [steered.id, steer.type])).toEqual([
            ['running', 'stop'],
            ['failed', 'retry'],
        ]);
    });
});

describe('RunTimeline states', () => {
    it('says so when the run has no steps yet', () => {
        render(<RunTimeline run={notStartedRun()} now={T0} />);

        expect(screen.getByText('No steps yet.')).toBeInTheDocument();
        expect(screen.queryByRole('list')).toBeNull();
    });

    it('shows a loading state while there is no run yet', () => {
        render(<RunTimeline run={null} loading />);

        const loading = document.querySelector('[data-slot="run-timeline"]')!;

        expect(loading).toHaveAttribute('aria-busy', 'true');
        expect(screen.getByRole('status')).toHaveTextContent('Loading the run');
        expect(screen.queryByText('No steps yet.')).toBeNull();
    });

    it('shows why the run could not be loaded, with Try again when the app can', async () => {
        const onReload = vi.fn();

        render(<RunTimeline run={null} error="The server answered 502." onReload={onReload} />);

        const alert = screen.getByRole('alert');

        expect(alert).toHaveTextContent('The run could not be loaded');
        expect(alert).toHaveTextContent('The server answered 502.');

        await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));

        expect(onReload).toHaveBeenCalledOnce();
        expect(screen.queryByText('No steps yet.')).toBeNull();
    });

    it('keeps the steps it has when a later load fails', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} error="Lost the connection." />);

        expect(screen.getByRole('alert')).toHaveTextContent('Lost the connection.');
        expect(step('collect')).toBeInTheDocument();
    });

    it('sums the run up above its steps: its status, steps and time', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        const summary = document.querySelector('[data-slot="run-timeline-summary"]')!;

        expect(summary).toHaveTextContent('Needs you');
        expect(summary).toHaveTextContent('17 steps');
        expect(summary).toHaveTextContent('started 13m ago · 1:47:00 PM');
        expect(summary).toHaveTextContent('13m 00s');
    });
});

describe('RunTimeline at length', () => {
    /*
     | 30 steps here: jsdom takes over a minute to draw 500 on a busy machine.
     | The model's tests check a run of 500, and the ManySteps story draws one
     | in the browser, where it is timed.
     */
    it('draws a long run in order, its groups and earlier attempts folded', () => {
        render(<RunTimeline run={longTimeline(T0, 30)} now={T0} />);

        // By label, and within one step at a time: a role query over the whole run is slow in jsdom.
        const list = screen.getByLabelText('A run of 30 steps');

        expect(list).toHaveRole('list');
        expect(idsIn(list)).toEqual(Array.from({ length: 30 }, (_, index) => `step-${index + 1}`));
        expect(within(step('step-10')).getByRole('button', { name: '3 sub-steps of Step 10' })).toHaveAttribute(
            'aria-expanded',
            'false',
        );
        expect(
            within(step('step-25')).getByRole('button', { name: '1 earlier attempt of Step 25' }),
        ).toHaveAttribute('aria-expanded', 'false');
        expect(step('step-30')).toHaveAttribute('data-status', 'running');
    });

    it('fires no event for a key it does not handle', () => {
        render(<RunTimeline run={releaseTimeline(T0)} now={T0} onSelect={() => {}} />);

        const name = within(step('collect')).getByRole('button', { name: 'Collect' });

        expect(fireEvent.keyDown(name, { key: 'a' })).toBe(true);
        expect(fireEvent.keyDown(name, { key: 'ArrowDown' })).toBe(false);
    });
});
