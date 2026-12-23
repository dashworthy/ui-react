import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clickClock } from '../../lib/runs/settled-click';
import type { RunNode, RunStatus, RunStep } from '../../lib/runs/types';
import { RunInbox } from './inbox';
import { inboxRuns } from './inbox-fixtures';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const at = (seconds: number) => new Date(T0 + seconds * SECOND).toISOString();

const run = (id: string, status: RunStatus, extra: Partial<RunNode> = {}): RunNode => ({ id, name: id, status, ...extra });

/** The card of the run whose id is `key`. */
const cardOf = (key: string) => document.querySelector<HTMLElement>(`[data-slot="run-inbox-card"][data-run-key="${CSS.escape(key)}"]`)!;

/** The column group whose title is `title`. */
const columnOf = (title: RegExp | string) => screen.getByRole('group', { name: title });

/** The keys of a column's cards, in order. */
const keysIn = (id: string) =>
    [...document.querySelectorAll<HTMLElement>(`[data-slot="run-inbox-column"][data-column="${id}"] [data-slot="run-inbox-card"]`)].map(
        (card) => card.dataset.runKey,
    );

const announcer = () => document.querySelector('[data-slot="run-inbox-announcer"]')!;

/*
 | A pointer's click on Approve or Reject counts only half a second after
 | the button appeared or moved. The guard's clock moves on a second each
 | time it is read, so the clicks here count.
 */
beforeEach(() => {
    let ms = 0;

    vi.spyOn(clickClock, 'now').mockImplementation(() => (ms += 1_000));
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('RunInbox columns', () => {
    it('puts each run in its status’s column, Running, Needs you and Ended, in the order given', () => {
        render(<RunInbox runs={inboxRuns(T0)} now={T0} timeZone="UTC" />);

        expect(screen.getAllByRole('group').map((group) => group.getAttribute('aria-label'))).toEqual([
            'Running, 3 runs',
            'Needs you, 1 run',
            'Ended, 3 runs',
        ]);
        expect(keysIn('running')).toEqual(['run-212', 'run-214', 'run-215']);
        expect(keysIn('needs-person')).toEqual(['run-209']);
        expect(keysIn('ended')).toEqual(['run-207', 'run-205', 'run-201']);
    });

    it('shows each column’s count beside its title', () => {
        render(<RunInbox runs={inboxRuns(T0)} now={T0} />);

        expect(within(columnOf('Running, 3 runs')).getByText('3', { selector: '[data-part="count"]' })).toBeInTheDocument();
        expect(within(columnOf('Needs you, 1 run')).getByText('1', { selector: '[data-part="count"]' })).toBeInTheDocument();
    });

    it('puts a run in a status it does not know in Running, drawn by the status’s own name', () => {
        render(<RunInbox runs={[run('odd', 'paused' as RunStatus)]} now={T0} />);

        expect(keysIn('running')).toEqual(['odd']);
        expect(within(cardOf('odd')).getByText('paused')).toBeInTheDocument();
    });

    it('says when a column holds nothing', () => {
        render(<RunInbox runs={[]} now={T0} />);

        expect(within(columnOf('Running, 0 runs')).getByText('Nothing running.')).toBeInTheDocument();
        expect(within(columnOf('Needs you, 0 runs')).getByText('Nothing needs you.')).toBeInTheDocument();
        expect(within(columnOf('Ended, 0 runs')).getByText('Nothing has ended.')).toBeInTheDocument();
    });

    it('names the inbox as a region, `Inbox` by default', () => {
        const { rerender } = render(<RunInbox runs={[]} />);

        expect(screen.getByRole('region', { name: 'Inbox' })).toBeInTheDocument();

        rerender(<RunInbox runs={[]} label="Your runs" />);

        expect(screen.getByRole('region', { name: 'Your runs' })).toBeInTheDocument();
    });
});

describe('RunInbox layout', () => {
    it('lays its columns side by side as a board by default, and one under another as a list', () => {
        const { rerender } = render(<RunInbox runs={inboxRuns(T0)} now={T0} />);
        const columns = () => document.querySelector('[data-slot="run-inbox-columns"]')!;

        expect(screen.getByRole('region')).toHaveAttribute('data-layout', 'board');
        expect(columns()).toHaveClass('grid-cols-1', '@3xl:grid-cols-3');

        rerender(<RunInbox runs={inboxRuns(T0)} now={T0} layout="list" />);

        expect(screen.getByRole('region')).toHaveAttribute('data-layout', 'list');
        expect(columns()).toHaveClass('grid-cols-1');
        expect(columns()).not.toHaveClass('@3xl:grid-cols-3');
    });

    it('shows Board and List only when the app takes the layout, the one shown pressed', async () => {
        const onLayoutChange = vi.fn();
        const { rerender } = render(<RunInbox runs={[]} />);

        expect(screen.queryByRole('group', { name: 'Layout' })).toBeNull();

        rerender(<RunInbox runs={[]} onLayoutChange={onLayoutChange} />);

        const layout = screen.getByRole('group', { name: 'Layout' });

        expect(within(layout).getByRole('button', { name: 'Board' })).toHaveAttribute('aria-pressed', 'true');
        expect(within(layout).getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'false');

        await userEvent.click(within(layout).getByRole('button', { name: 'List' }));

        expect(onLayoutChange).toHaveBeenCalledWith('list');
    });
});

describe('RunInbox cards', () => {
    it('shows a run’s name, caption, status, time and activity, and what it asks or why it ended', () => {
        render(<RunInbox runs={inboxRuns(T0)} now={T0} timeZone="UTC" />);

        const running = within(cardOf('run-212'));

        expect(running.getByText('Release notes for 4.2')).toBeInTheDocument();
        expect(running.getByText('acme-api · release-notes')).toBeInTheDocument();
        expect(running.getByText('Running')).toBeInTheDocument();
        expect(running.getByText('4m 12s')).toBeInTheDocument();
        expect(running.getByText('Drafting the changelog section')).toBeInTheDocument();

        expect(within(cardOf('run-209')).getByText('Deploy build 4.2.0-rc.3 to staging? The smoke tests passed.')).toBeInTheDocument();
        expect(cardOf('run-209').querySelector('[data-part="question"]')).toHaveTextContent(/^Asks: Deploy build/);
        expect(within(cardOf('run-205')).getByText('Migration 0042 timed out after 300 s on the orders table.')).toBeInTheDocument();
        expect(within(cardOf('run-207')).getByText('8m 05s')).toBeInTheDocument();
    });

    it('says a run waiting on a person does not say what it asks, when it gives no reason', () => {
        render(<RunInbox runs={[run('gate', 'needs-person')]} now={T0} />);

        expect(cardOf('gate').querySelector('[data-part="question"]')).toHaveTextContent('Asks: It does not say what it asks.');
    });

    it('names each card by its run’s name and describes it by its status, time, caption, activity and reason', () => {
        render(<RunInbox runs={inboxRuns(T0)} now={T0} timeZone="UTC" />);

        const card = cardOf('run-209');
        const described = (card.getAttribute('aria-describedby') ?? '')
            .split(' ')
            .map((id) => document.getElementById(id)?.textContent);

        expect(card).toHaveAccessibleName('Ship 4.2 to staging');
        expect(described).toEqual([
            'Needs you',
            '18m 00s',
            'acme-api · deploy',
            'Gate: staging sign-off',
            'Asks: Deploy build 4.2.0-rc.3 to staging? The smoke tests passed.',
        ]);
    });

    it('describes a card by only what it shows', () => {
        render(<RunInbox runs={[run('bare', 'not-started')]} now={T0} />);

        const card = cardOf('bare');

        expect(card.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)?.textContent)).toEqual([
            'Not started',
        ]);
    });

    it('gives a time’s start and end in its title, in the zone given, and a live one as still going', () => {
        render(<RunInbox runs={inboxRuns(T0)} now={T0} timeZone="UTC" />);

        expect(within(cardOf('run-207')).getByText('8m 05s')).toHaveAttribute('title', 'From 12:00:00 PM to 12:08:05 PM');
        expect(within(cardOf('run-212')).getByText('4m 12s')).toHaveAttribute('title', 'From 1:55:48 PM, still going');
    });

    it('ticks a live run’s time on the viewer’s clock', () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
        vi.setSystemTime(T0);

        render(<RunInbox runs={inboxRuns(T0)} />);

        const time = () => cardOf('run-212').querySelector('[data-part="time"]');

        expect(time()).toHaveTextContent('4m 12s');

        act(() => vi.advanceTimersByTime(3 * SECOND));

        expect(time()).toHaveTextContent('4m 15s');
    });

    it('shows no time for a run not started, or with no start', () => {
        render(<RunInbox runs={[run('queued', 'not-started', { start: at(0) }), run('no-start', 'running')]} now={T0 + MINUTE} />);

        expect(cardOf('queued').querySelector('[data-part="time"]')).toBeNull();
        expect(cardOf('no-start').querySelector('[data-part="time"]')).toBeNull();
    });

    it('draws a run not started or stopped muted, dashed', () => {
        render(<RunInbox runs={inboxRuns(T0)} now={T0} />);

        expect(cardOf('run-215')).toHaveClass('border-dashed');
        expect(cardOf('run-201')).toHaveClass('border-dashed');
        expect(cardOf('run-212')).not.toHaveClass('border-dashed');
    });
});

describe('RunInbox last steps', () => {
    it('folds a run’s last steps, and unfolds them with their times on a press', async () => {
        render(<RunInbox runs={inboxRuns(T0)} now={T0} timeZone="UTC" />);

        const toggle = within(cardOf('run-212')).getByRole('button', { name: 'Last 4 steps of Release notes for 4.2' });

        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect(cardOf('run-212').querySelector('[data-part="steps"]')).toBeNull();

        await userEvent.click(toggle);

        expect(toggle).toHaveAttribute('aria-expanded', 'true');

        const list = within(cardOf('run-212')).getByRole('list', { name: 'Last steps of Release notes for 4.2' });

        expect(toggle).toHaveAttribute('aria-controls', list.parentElement!.id);
        expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
            'Run started, Done1:55:48 PM',
            'Collected 14 merged pull requests, Done1:56:10 PM',
            'Grouped the changes by area, Done1:57:00 PM',
            'Drafting the changelog section, Running1:59:00 PM',
        ]);

        await userEvent.click(toggle);

        expect(cardOf('run-212').querySelector('[data-part="steps"]')).toBeNull();
    });

    it('dates a step that is not today', async () => {
        const steps: RunStep[] = [{ label: 'Started yesterday', at: at(-20 * 60 * 60) }, { label: 'Today', at: at(-60) }];

        render(<RunInbox runs={[run('long', 'running', { start: at(-20 * 60 * 60), steps })]} now={T0} timeZone="UTC" />);

        await userEvent.click(within(cardOf('long')).getByRole('button', { name: /^Last 2 steps/ }));

        expect([...cardOf('long').querySelectorAll('[data-part="at"]')].map((time) => time.textContent)).toEqual([
            'Dec 21, 6:00:00 PM',
            '1:59:00 PM',
        ]);
    });

    it('says a single step, and counts the earlier steps it does not show', async () => {
        const many = Array.from({ length: 25 }, (_, i): RunStep => ({ label: `Step ${i}` }));

        render(<RunInbox runs={[run('one', 'running', { steps: [{ label: 'Only' }] }), run('many', 'running', { steps: many })]} now={T0} />);

        expect(within(cardOf('one')).getByRole('button', { name: 'Last step of one' })).toHaveTextContent('Last step');

        await userEvent.click(within(cardOf('many')).getByRole('button', { name: 'Last 20 steps of many' }));

        expect(within(cardOf('many')).getByText('5 earlier steps not shown.')).toBeInTheDocument();
        expect(within(cardOf('many')).getAllByRole('listitem')[0]).toHaveTextContent('Step 5');
    });

    it('shows no steps button for a run with none', () => {
        render(<RunInbox runs={[run('none', 'running')]} now={T0} />);

        expect(within(cardOf('none')).queryByRole('button')).toBeNull();
    });

    it('keeps a run’s steps unfolded when the runs change around it', async () => {
        const runs = inboxRuns(T0);
        const { rerender } = render(<RunInbox runs={runs} now={T0} />);

        await userEvent.click(within(cardOf('run-212')).getByRole('button', { name: /^Last 4 steps/ }));

        rerender(<RunInbox runs={[run('new', 'running'), ...runs.map((one) => ({ ...one }))]} now={T0} />);

        expect(cardOf('run-212').querySelector('[data-part="steps"]')).not.toBeNull();
    });
});

describe('RunInbox Open', () => {
    it('shows Open only when the app passes onOpen, and calls it with the host’s run', async () => {
        const runs = inboxRuns(T0);
        const onOpen = vi.fn();
        const { rerender } = render(<RunInbox runs={runs} now={T0} />);

        expect(screen.queryByRole('button', { name: /^Open / })).toBeNull();

        rerender(<RunInbox runs={runs} now={T0} onOpen={onOpen} />);

        expect(screen.getAllByRole('button', { name: /^Open / })).toHaveLength(7);

        await userEvent.click(within(cardOf('run-205')).getByRole('button', { name: 'Open Migrate the billing tables' }));

        expect(onOpen).toHaveBeenCalledTimes(1);
        expect(onOpen.mock.calls[0][0]).toBe(runs[5]);
    });
});

describe('RunInbox answers', () => {
    it('shows Approve and Reject on a run waiting on a person only when the app passes onAnswer', () => {
        const { rerender } = render(<RunInbox runs={inboxRuns(T0)} now={T0} />);

        expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();

        rerender(<RunInbox runs={inboxRuns(T0)} now={T0} onAnswer={vi.fn()} />);

        expect(screen.getAllByRole('button', { name: /^Approve/ })).toHaveLength(1);
        expect(within(cardOf('run-209')).getByRole('button', { name: 'Approve Ship 4.2 to staging' })).toBeInTheDocument();
        expect(within(cardOf('run-209')).getByRole('button', { name: 'Reject Ship 4.2 to staging' })).toBeInTheDocument();
    });

    it('answers through onAnswer with the host’s run, once, saying what it sends', async () => {
        const runs = inboxRuns(T0);
        const onAnswer = vi.fn();

        render(<RunInbox runs={runs} now={T0} onAnswer={onAnswer} />);

        await userEvent.click(screen.getByRole('button', { name: 'Approve Ship 4.2 to staging' }));
        await userEvent.click(screen.getByRole('button', { name: 'Approving Ship 4.2 to staging…' }));
        await userEvent.click(screen.getByRole('button', { name: 'Reject Ship 4.2 to staging' }));

        expect(onAnswer).toHaveBeenCalledTimes(1);
        expect(onAnswer.mock.calls[0][0]).toBe(runs[3]);
        expect(onAnswer.mock.calls[0][1]).toBe('approve');
        expect(screen.getByRole('button', { name: 'Approving Ship 4.2 to staging…' })).toHaveAttribute('aria-disabled', 'true');
    });

    it('shows the host’s answerError on the run it was for, and takes an answer there again', async () => {
        const runs = inboxRuns(T0);
        const onAnswer = vi.fn();
        const { rerender } = render(<RunInbox runs={runs} now={T0} onAnswer={onAnswer} answerError={null} />);

        await userEvent.click(screen.getByRole('button', { name: 'Approve Ship 4.2 to staging' }));

        rerender(<RunInbox runs={runs} now={T0} onAnswer={onAnswer} answerError="The gate was already answered." />);

        const alert = within(cardOf('run-209')).getByRole('alert');

        expect(alert).toHaveTextContent('The answer was not taken');
        expect(alert).toHaveTextContent('The gate was already answered.');

        await userEvent.click(screen.getByRole('button', { name: 'Reject Ship 4.2 to staging' }));

        expect(onAnswer).toHaveBeenCalledTimes(2);
        expect(onAnswer.mock.calls[1][1]).toBe('reject');
    });

    it('shows an answerError over the inbox when nothing was sent, or its run is not drawn', () => {
        render(<RunInbox runs={inboxRuns(T0)} now={T0} onAnswer={vi.fn()} answerError="The server is not reachable." />);

        const alert = screen.getByRole('alert');

        expect(alert.closest('[data-slot="run-inbox-card"]')).toBeNull();
        expect(alert).toHaveTextContent('The server is not reachable.');
    });

    it('takes no message that is not text', () => {
        render(<RunInbox runs={inboxRuns(T0)} now={T0} answerError={new Error('no') as unknown as string} steerError={{} as unknown as string} />);

        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('takes an answer again once the run has moved on and waits on a person again', async () => {
        const runs = inboxRuns(T0);
        const onAnswer = vi.fn();
        const gate = runs[3];
        const { rerender } = render(<RunInbox runs={runs} now={T0} onAnswer={onAnswer} />);

        await userEvent.click(screen.getByRole('button', { name: 'Approve Ship 4.2 to staging' }));

        rerender(<RunInbox runs={runs.map((one) => (one === gate ? { ...gate, status: 'running' } : one))} now={T0} onAnswer={onAnswer} />);
        rerender(<RunInbox runs={runs.map((one) => (one === gate ? { ...gate, reason: 'Promote to production?' } : one))} now={T0} onAnswer={onAnswer} />);

        await userEvent.click(screen.getByRole('button', { name: 'Approve Ship 4.2 to staging' }));

        expect(onAnswer).toHaveBeenCalledTimes(2);
    });

    it('gives focus back to the card in its new column when an answer moves it on', async () => {
        const runs = inboxRuns(T0);
        const gate = runs[3];
        const { rerender } = render(<RunInbox runs={runs} now={T0} onAnswer={vi.fn()} />);

        await userEvent.click(screen.getByRole('button', { name: 'Approve Ship 4.2 to staging' }));

        expect(document.activeElement).toHaveAccessibleName('Approving Ship 4.2 to staging…');

        rerender(<RunInbox runs={runs.map((one) => (one === gate ? { ...gate, status: 'running' } : one))} now={T0} onAnswer={vi.fn()} />);

        expect(keysIn('running')).toContain('run-209');
        expect(document.activeElement).toBe(cardOf('run-209'));
    });
});

describe('RunInbox steering', () => {
    it('shows Stop on a live run and Retry on a failed or stopped one, only when the app passes onSteer', () => {
        const { rerender } = render(<RunInbox runs={inboxRuns(T0)} now={T0} />);

        expect(screen.queryByRole('button', { name: /^(Stop|Retry) / })).toBeNull();

        rerender(<RunInbox runs={inboxRuns(T0)} now={T0} onSteer={vi.fn()} />);

        expect(screen.getAllByRole('button', { name: /^Stop / }).map((button) => button.closest('li')!.dataset.runKey)).toEqual([
            'run-212',
            'run-214',
            'run-209',
        ]);
        expect(screen.getAllByRole('button', { name: /^Retry / }).map((button) => button.closest('li')!.dataset.runKey)).toEqual([
            'run-205',
            'run-201',
        ]);
    });

    it('retries through onSteer with the host’s run, once, until the host says it was not taken', async () => {
        const runs = inboxRuns(T0);
        const onSteer = vi.fn();
        const { rerender } = render(<RunInbox runs={runs} now={T0} onSteer={onSteer} steerError={null} />);

        await userEvent.click(screen.getByRole('button', { name: 'Retry Migrate the billing tables' }));

        expect(onSteer).toHaveBeenCalledWith(runs[5], { type: 'retry' });
        expect(onSteer.mock.calls[0][0]).toBe(runs[5]);

        await userEvent.click(screen.getByRole('button', { name: 'Retrying Migrate the billing tables…' }));

        expect(onSteer).toHaveBeenCalledTimes(1);

        rerender(<RunInbox runs={runs} now={T0} onSteer={onSteer} steerError="Retries are paused." />);

        expect(within(cardOf('run-205')).getByRole('alert')).toHaveTextContent('The run was not steeredRetries are paused.');

        await userEvent.click(screen.getByRole('button', { name: 'Retry Migrate the billing tables' }));

        expect(onSteer).toHaveBeenCalledTimes(2);
    });

    it('sends a Stop again after it has said "Stopping…" for a while', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

        const onSteer = vi.fn();

        render(<RunInbox runs={inboxRuns(T0)} now={T0} onSteer={onSteer} />);

        fireEvent.click(screen.getByRole('button', { name: 'Stop Release notes for 4.2' }));

        expect(screen.getByRole('button', { name: 'Stopping Release notes for 4.2…' })).toHaveAttribute('aria-disabled', 'true');

        act(() => vi.advanceTimersByTime(3_000));
        fireEvent.click(screen.getByRole('button', { name: 'Stop Release notes for 4.2' }));

        expect(onSteer).toHaveBeenCalledTimes(2);
    });

    it('gives focus back to the card in its new column when Retry moves it on', async () => {
        const runs = inboxRuns(T0);
        const failed = runs[5];
        const { rerender } = render(<RunInbox runs={runs} now={T0} onSteer={vi.fn()} />);

        await userEvent.click(screen.getByRole('button', { name: 'Retry Migrate the billing tables' }));

        rerender(<RunInbox runs={runs.map((one) => (one === failed ? { ...failed, status: 'running', end: undefined } : one))} now={T0} onSteer={vi.fn()} />);

        expect(keysIn('running')).toContain('run-205');
        expect(document.activeElement).toBe(cardOf('run-205'));
    });
});

describe('RunInbox announcements', () => {
    it('tells nothing of the runs it first draws', () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        render(<RunInbox runs={inboxRuns(T0)} now={T0} />);

        act(() => vi.advanceTimersByTime(2 * SECOND));

        expect(announcer()).toHaveTextContent('');
    });

    it('tells, a second later, of the runs that came to need a person or ended', () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

        const runs = inboxRuns(T0);
        const { rerender } = render(<RunInbox runs={runs} now={T0} />);

        rerender(
            <RunInbox
                runs={runs.map((one) =>
                    one.id === 'run-212' ? { ...one, status: 'needs-person' } : one.id === 'run-214' ? { ...one, status: 'failed' } : one,
                )}
                now={T0}
            />,
        );

        act(() => vi.advanceTimersByTime(999));

        expect(announcer()).toHaveTextContent('');

        act(() => vi.advanceTimersByTime(1));

        expect(announcer()).toHaveTextContent('Release notes for 4.2 needs you. Nightly dependency audit failed.');
    });

    it('joins what comes within a second into one telling, each as it then is', () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

        const runs = [run('a', 'running'), run('b', 'running'), run('c', 'running')];
        const { rerender } = render(<RunInbox runs={runs} now={T0} />);

        rerender(<RunInbox runs={[run('a', 'done'), run('b', 'running'), run('c', 'running')]} now={T0} />);
        act(() => vi.advanceTimersByTime(400));
        rerender(<RunInbox runs={[run('a', 'failed'), run('b', 'needs-person'), run('c', 'running')]} now={T0} />);
        act(() => vi.advanceTimersByTime(400));
        rerender(<RunInbox runs={[run('a', 'failed'), run('b', 'running'), run('c', 'done')]} now={T0} />);
        act(() => vi.advanceTimersByTime(200));

        expect(announcer()).toHaveTextContent(/^a failed\. c is done\.$/);
    });

    it('tells of the first three and counts the rest', () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

        const runs = Array.from({ length: 6 }, (_, i) => run(`r${i}`, 'running'));
        const { rerender } = render(<RunInbox runs={runs} now={T0} />);

        rerender(<RunInbox runs={runs.map((one) => ({ ...one, status: 'done' }))} now={T0} />);
        act(() => vi.advanceTimersByTime(SECOND));

        expect(announcer()).toHaveTextContent('r0 is done. r1 is done. r2 is done. And 3 more.');
    });

    it('tells nothing of the first runs after an inbox drawn empty while it loads, then tells of a later change', () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

        const { rerender } = render(<RunInbox runs={[]} now={T0} />);

        rerender(<RunInbox runs={[run('a', 'needs-person'), run('b', 'running')]} now={T0} />);
        act(() => vi.advanceTimersByTime(SECOND));

        expect(announcer()).toHaveTextContent('');

        rerender(<RunInbox runs={[run('a', 'needs-person'), run('b', 'failed')]} now={T0} />);
        act(() => vi.advanceTimersByTime(SECOND));

        expect(announcer()).toHaveTextContent('b failed.');
    });

    it('tells the same words again when the same thing comes again, as a run that fails, is retried and fails again', () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

        const { rerender } = render(<RunInbox runs={[run('a', 'running')]} now={T0} />);
        const changes: string[] = [];
        const observer = new MutationObserver(() => undefined);
        /* What the region says once a second has passed, when its text changed in it. */
        const told = () => {
            act(() => vi.advanceTimersByTime(SECOND));

            if (observer.takeRecords().length > 0) {
                changes.push(announcer().textContent!);
            }
        };

        observer.observe(announcer(), { childList: true, characterData: true, subtree: true });

        rerender(<RunInbox runs={[run('a', 'failed')]} now={T0} />);
        told();
        rerender(<RunInbox runs={[run('a', 'running')]} now={T0} />);
        told();
        rerender(<RunInbox runs={[run('a', 'failed')]} now={T0} />);
        told();
        observer.disconnect();

        expect(changes.map((text) => text.trim())).toEqual(['a failed.', 'a failed.']);
    });

    it('keeps bidirectional controls out of what it tells', () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

        const { rerender } = render(<RunInbox runs={[run('a', 'running', { name: '\u202Eevil\u202C name' })]} now={T0} />);

        rerender(<RunInbox runs={[run('a', 'done', { name: '\u202Eevil\u202C name' })]} now={T0} />);
        act(() => vi.advanceTimersByTime(SECOND));

        expect(announcer().textContent).toBe('evil name is done.');
    });
});

describe('RunInbox text from the data', () => {
    const tricky = () => [
        run('a', 'needs-person', {
            name: '\u202Eemaner\u202C plan',
            caption: '\u2067caption\u2069',
            activity: '\u200Factivity',
            reason: '\u202Ereason',
            steps: [{ label: '\u202Estep' }],
        }),
        run('b', 'failed', { name: 'b', reason: '\u202Ewhy' }),
    ];

    it('isolates each text where it is shown', async () => {
        render(<RunInbox runs={tricky()} now={T0} />);

        await userEvent.click(within(cardOf('a')).getByRole('button', { name: /^Last step/ }));

        const isolated = (text: string) => {
            const element = screen.getByText(text, { exact: false, selector: 'span[dir="auto"]' });

            return element.className.includes('[unicode-bidi:isolate]');
        };

        expect(['emaner', 'caption', 'activity', 'reason', 'step', 'why'].every(isolated)).toBe(true);
    });

    it('keeps bidirectional controls out of names, labels and titles', () => {
        render(<RunInbox runs={tricky()} now={T0} onAnswer={vi.fn()} onOpen={vi.fn()} />);

        const card = cardOf('a');
        const texts = [
            card.querySelector('[data-part="name"]')!.getAttribute('title'),
            card.querySelector('[data-part="caption"]')!.getAttribute('title'),
            card.querySelector('[data-part="activity"]')!.getAttribute('title'),
            ...within(card)
                .getAllByRole('button')
                .map((button) => button.getAttribute('aria-label')),
        ];

        expect(texts.filter((text) => text !== null && /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/.test(text))).toEqual([]);
        expect(within(card).getByRole('button', { name: 'Approve emaner plan' })).toBeInTheDocument();
    });

    it('draws a run whose name is null, a number or missing by its name or its id, and an activity that is a number', () => {
        const runs = [
            { id: 'null-name', name: null, status: 'running' },
            { id: 'number-name', name: 42, status: 'running', activity: 7 },
            { id: 'no-name', status: 'running', caption: {}, reason: [] },
        ] as unknown as RunNode[];

        render(<RunInbox runs={runs} now={T0} />);

        expect(cardOf('null-name')).toHaveAccessibleName('null-name');
        expect(cardOf('number-name')).toHaveAccessibleName('42');
        expect(within(cardOf('number-name')).getByText('7')).toBeInTheDocument();
        expect(cardOf('no-name')).toHaveAccessibleName('no-name');
        expect(cardOf('no-name').querySelector('[data-part="caption"]')).toBeNull();
        expect(cardOf('no-name').querySelector('[data-part="reason"]')).toBeNull();
    });
});

describe('RunInbox data as a host sends it', () => {
    it('leaves out entries that are not runs, and draws runs that are not a list as none', () => {
        const { rerender } = render(<RunInbox runs={[null, 'x', { name: 'no id' }, run('kept', 'done')] as unknown as RunNode[]} now={T0} />);

        expect(document.querySelectorAll('[data-slot="run-inbox-card"]')).toHaveLength(1);

        rerender(<RunInbox runs={{ length: 2 } as unknown as RunNode[]} now={T0} />);

        expect(document.querySelectorAll('[data-slot="run-inbox-card"]')).toHaveLength(0);
    });

    it('draws the first run of each id: one Open opens one, and its key is its id', async () => {
        const onOpen = vi.fn();
        const runs = [run('a', 'running', { name: 'First' }), run('a', 'done', { name: 'Second' })];

        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        render(<RunInbox runs={runs} now={T0} onOpen={onOpen} />);

        expect(screen.getAllByRole('button', { name: /^Open/ })).toHaveLength(1);
        expect(screen.queryByText('Second')).toBeNull();

        await userEvent.click(screen.getByRole('button', { name: 'Open First' }));

        expect(onOpen.mock.calls[0][0]).toBe(runs[0]);
    });

    it('warns once in development for each set of ids given twice, naming them', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const runs = [run('a', 'running'), run('a', 'done'), run('b', 'done'), run('b', 'done')];
        const { rerender } = render(<RunInbox runs={runs} now={T0} />);

        rerender(<RunInbox runs={[...runs]} now={T0} />);

        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toBe(
            'RunInbox: "a", "b" are ids of more than one run. Each id keeps its first run; the later ones are left out.',
        );

        rerender(<RunInbox runs={[...runs, run('c', 'done'), run('c', 'done')]} now={T0} />);

        expect(warn).toHaveBeenCalledTimes(2);
    });

    it('names at most 20 ids, then how many more, with controls written as escapes', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const runs = Array.from({ length: 23 }, (_, i) => run(i === 0 ? 'x\u202Ey' : `id-${i}`, 'done'));

        render(<RunInbox runs={[...runs, ...runs]} now={T0} />);

        expect(warn.mock.calls[0][0]).toMatch(/^RunInbox: "x\\u\{202E\}y", "id-1", .* "id-19", and 3 more, are ids of more than one run\./);
    });

    it('warns of nothing in a production build', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        vi.stubEnv('NODE_ENV', 'production');

        try {
            render(<RunInbox runs={[run('a', 'done'), run('a', 'done')]} now={T0} />);
        } finally {
            vi.unstubAllEnvs();
        }

        expect(warn).not.toHaveBeenCalled();
    });
});

/* Review fixes: a new question, a numeric error, a null step status and a reload drawn empty. */
const askingGate: RunNode = { id: 'run-209', name: 'Ship 4.2 to staging', status: 'needs-person', reason: 'Review the changes?' };

describe('M1: a run that still waits on a person, on a new question', () => {
    it('control: takes an answer again once its status has changed and come back (the PR’s own case)', async () => {
        const onAnswer = vi.fn();
        const { rerender } = render(<RunInbox runs={[askingGate]} onAnswer={onAnswer} />);

        await userEvent.click(screen.getByRole('button', { name: 'Approve Ship 4.2 to staging' }));
        rerender(<RunInbox runs={[{ ...askingGate, status: 'running' }]} onAnswer={onAnswer} />);
        rerender(<RunInbox runs={[{ ...askingGate, reason: 'Deploy to production?' }]} onAnswer={onAnswer} />);
        await userEvent.click(screen.getByRole('button', { name: 'Approve Ship 4.2 to staging' }));

        expect(onAnswer).toHaveBeenCalledTimes(2);
    });

    it('takes an answer to the next gate when the host passes the run waiting on a new question with no status between', async () => {
        const onAnswer = vi.fn();
        const { rerender } = render(<RunInbox runs={[askingGate]} onAnswer={onAnswer} answerError={null} />);

        await userEvent.click(screen.getByRole('button', { name: 'Approve Ship 4.2 to staging' }));
        expect(onAnswer).toHaveBeenCalledTimes(1);

        /* The host took the answer: the run now waits at its next gate (or a parallel branch's gate), still needs-person. */
        rerender(<RunInbox runs={[{ ...askingGate, reason: 'Deploy to production?' }]} onAnswer={onAnswer} answerError={null} />);

        expect(within(cardOf('run-209')).getByText(/Deploy to production\?/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^Approv/ })).not.toHaveAttribute('aria-disabled');
        await userEvent.click(screen.getByRole('button', { name: /^Approv/ }));
        expect(onAnswer).toHaveBeenCalledTimes(2);
    });
});

describe('L1: answerError and steerError are read with dataText, as #26, #31 and #32 read them', () => {
    it('shows a numeric answerError on its run, and takes an answer there again', async () => {
        const onAnswer = vi.fn();
        const { rerender } = render(<RunInbox runs={[askingGate]} onAnswer={onAnswer} answerError={null} />);

        await userEvent.click(screen.getByRole('button', { name: 'Approve Ship 4.2 to staging' }));
        rerender(<RunInbox runs={[askingGate]} onAnswer={onAnswer} answerError={503 as unknown as string} />);

        expect(within(cardOf('run-209')).getByRole('alert')).toHaveTextContent('503');
        await userEvent.click(screen.getByRole('button', { name: 'Reject Ship 4.2 to staging' }));
        expect(onAnswer).toHaveBeenCalledTimes(2);
    });

    it('shows a numeric steerError on its run, and takes a Retry there again', async () => {
        const failed: RunNode = { id: 'run-205', name: 'Migrate the billing tables', status: 'failed', reason: 'Lock timeout.' };
        const onSteer = vi.fn();
        const { rerender } = render(<RunInbox runs={[failed]} onSteer={onSteer} steerError={null} />);

        await userEvent.click(screen.getByRole('button', { name: 'Retry Migrate the billing tables' }));
        rerender(<RunInbox runs={[failed]} onSteer={onSteer} steerError={409 as unknown as string} />);

        expect(within(cardOf('run-205')).getByRole('alert')).toHaveTextContent('409');
        await userEvent.click(screen.getByRole('button', { name: 'Retry Migrate the billing tables' }));
        expect(onSteer).toHaveBeenCalledTimes(2);
    });
});

describe('L2: a step whose status is null', () => {
    it('reads it as no status, as it reads one left out', async () => {
        const running: RunNode = {
            id: 'run-212',
            name: 'Release notes for 4.2',
            status: 'running',
            steps: [
                { label: 'Run started', status: null as unknown as undefined },
                { label: 'Collected the pull requests' },
            ],
        };

        render(<RunInbox runs={[running]} now={0} />);
        await userEvent.click(screen.getByRole('button', { name: 'Last 2 steps of Release notes for 4.2' }));

        const [withNull, without] = [...document.querySelectorAll<HTMLElement>('[data-part="step"]')];

        expect(without.textContent).toBe('Collected the pull requests');
        expect(withNull.textContent).toBe('Run started');
        expect(withNull).not.toHaveAttribute('data-status');
        expect(withNull.querySelector('svg')!.getAttribute('class')).toBe(without.querySelector('svg')!.getAttribute('class'));
    });
});

describe('L3: the first runs after an inbox drawn empty, later on', () => {
    it('tells nothing when the host passes no runs while it reloads, then the same runs as before', () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

        const runs: RunNode[] = [
            { id: 'a', name: 'a', status: 'needs-person' },
            { id: 'b', name: 'b', status: 'failed' },
        ];
        const announcer = () => document.querySelector('[data-slot="run-inbox-announcer"]')!;
        const { rerender } = render(<RunInbox runs={runs} />);

        act(() => vi.advanceTimersByTime(2_000));
        rerender(<RunInbox runs={[]} />);
        rerender(<RunInbox runs={runs.map((one) => ({ ...one }))} />);
        act(() => vi.advanceTimersByTime(2_000));

        expect(announcer().textContent).toBe('');
    });
});
