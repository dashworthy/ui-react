import type { Decorator, Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { RunTimelineStep } from '../../lib/runs/types';
import { notStartedRun } from './run-fixtures';
import { RunTimeline } from './run-timeline';
import type { RunTimelineProps } from './run-timeline';
import {
    cancelledTimeline,
    deployTimeline,
    everyStatusTimeline,
    finishedTimeline,
    longTimeline,
    releaseTimeline,
} from './run-timeline-fixtures';

// The fixtures run back from the moment the stories load, so live times tick on from there.
const now = Date.now();

const meta = {
    title: 'Runs/RunTimeline',
    component: RunTimeline,
    parameters: { layout: 'padded' },
    decorators: [
        (Story) => (
            <div className="max-w-2xl">
                <Story />
            </div>
        ),
    ],
    args: {
        run: releaseTimeline(now),
        onSelect: fn(),
    },
} satisfies Meta<typeof RunTimeline>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The same story in dark mode, from theme.css's tokens. */
const inDark = (story: Story): Story => ({
    ...story,
    parameters: { ...story.parameters, themes: { themeOverride: 'dark' } },
    decorators: [
        ...((story.decorators as Decorator[] | undefined) ?? []),
        (Story) => (
            <div className="dark rounded-lg bg-background p-4 text-foreground">
                <Story />
            </div>
        ),
    ],
});

/**
 * The release run 13 minutes in: collected, drafted in a group of two
 * stages, edited, then verified in three parallel branches, where the links
 * check failed (open at first, as a failed branch is) and looped back to a
 * second edit and verify; the sign-off gate now waits for a person.
 */
export const InFlight: Story = {};
export const InFlightDark: Story = inDark(InFlight);

/** Signed off by a person, with a word on why, and published: the run's end closes the story. */
export const Finished: Story = { args: { run: finishedTimeline(now) } };
export const FinishedDark: Story = inDark(Finished);

/** Cancelled by a person while it wrote its draft. */
export const Cancelled: Story = { args: { run: cancelledTimeline(now) } };
export const CancelledDark: Story = inDark(Cancelled);

/**
 * A deploy whose tests passed on the third of three attempts, the first two
 * folded under it, and a child run under way, open at first.
 */
export const Retries: Story = { args: { run: deployTimeline(now) } };
export const RetriesDark: Story = inDark(Retries);

/** A step in each status the run model has: each marker has its icon, and its status is in words beside it. */
export const EveryStatus: Story = { args: { run: everyStatusTimeline(now) } };
export const EveryStatusDark: Story = inDark(EveryStatus);

/** An app that answers gates and steers steps: Approve and Reject on the waiting gate, Stop and Retry on steps. */
export const WithAnswersAndSteering: Story = {
    args: { run: everyStatusTimeline(now), onAnswer: fn(), onSteer: fn() },
};
export const WithAnswersAndSteeringDark: Story = inDark(WithAnswersAndSteering);

/** While the run loads: a skeleton in the steps' place, still where motion is not welcome. */
export const Loading: Story = { args: { run: null, loading: true } };
export const LoadingDark: Story = inDark(Loading);

/** A run opened but not started has no steps yet. */
export const Empty: Story = { args: { run: notStartedRun() } };
export const EmptyDark: Story = inDark(Empty);

/** The run could not be loaded, and the app can try again. */
export const LoadFailed: Story = {
    args: { run: null, error: 'The server answered 502 Bad Gateway.', onReload: fn() },
};
export const LoadFailedDark: Story = inDark(LoadFailed);

/** A later load failed: the steps already there stay, under the alert. */
export const LoadFailedOverSteps: Story = { args: { error: 'Lost the connection to the server. Retrying in 10s.' } };

/** In a narrow box, lines wrap and long names are cut short. */
export const Narrow: Story = {
    args: { run: deployTimeline(now) },
    decorators: [
        (Story) => (
            <div className="w-80 rounded-lg border border-solid p-3">
                <Story />
            </div>
        ),
    ],
};

/** The step with `id` in a story, to query within: a query over the whole run is slow in jsdom. */
const stepIn = (canvasElement: HTMLElement, id: string) =>
    within(canvasElement.querySelector<HTMLElement>(`[data-step-id="${id}"]`)!);

/** Opening the test step's earlier attempts: both failed, each with why. */
export const OpeningEarlierAttempts: Story = {
    args: { run: deployTimeline(now) },
    play: async ({ canvasElement }) => {
        const test = stepIn(canvasElement, 'test');
        const button = test.getByRole('button', { name: '2 earlier attempts of Test' });

        await userEvent.click(button);

        await expect(button).toHaveAttribute('aria-expanded', 'true');
        await expect(test.getByRole('list', { name: 'Earlier attempts of Test' })).toHaveTextContent(
            'import.spec.ts timed out after 60s.',
        );
    },
};

/** Down and Up move between the steps' names, and Enter selects. */
export const KeyboardWalk: Story = {
    play: async ({ canvasElement, args }) => {
        stepIn(canvasElement, 'collect').getByRole('button', { name: 'Collect' }).focus();
        await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');

        await expect(stepIn(canvasElement, 'edit-1').getByRole('button', { name: 'Edit', pressed: true })).toHaveFocus();
        await expect(args.onSelect).toHaveBeenCalled();
    },
};

/** Moves the deploy on every few seconds, appending a step each time, so new steps arrive under the reader. */
function Arriving(args: RunTimelineProps) {
    const [count, setCount] = useState(0);

    useEffect(() => {
        const timer = setInterval(() => setCount((current) => current + 1), 3_000);

        return () => clearInterval(timer);
    }, []);

    const run = deployTimeline(now);
    const arrived = Array.from({ length: count }, (_, index): RunTimelineStep => {
        const start = new Date(now + index * 3_000).toISOString();

        return {
            id: `arrived-${index + 1}`,
            name: `Check ${index + 1}`,
            caption: 'command',
            status: index === count - 1 ? 'running' : 'done',
            by: { name: 'smoke-test', kind: 'tool' },
            start,
            ...(index === count - 1 ? {} : { end: new Date(now + (index + 1) * 3_000).toISOString() }),
            activity: index === count - 1 ? 'Checking' : 'All good',
        };
    });

    return <RunTimeline {...args} run={{ ...run, children: [...run.children!, ...arrived] }} />;
}

/** Steps arriving every three seconds: they append, and what the reader opened stays open. */
export const LiveAppend: Story = { render: (args) => <Arriving {...args} /> };

/**
 * Two gates under a running step. Add two sub-steps grows the step, and
 * moves the gates down under a pointer aimed at one of them: their buttons
 * take no pointer's click for half a second after a move, so the click does
 * not land on the gate that came to stand there. What was sent shows by
 * the button.
 */
function Growing(args: RunTimelineProps) {
    const [parts, setParts] = useState(1);
    const [sent, setSent] = useState<string[]>([]);
    const at = (seconds: number) => new Date(now + seconds * 1_000).toISOString();
    const run: RunTimelineStep = {
        id: 'growing',
        name: 'Deploy 4.2',
        status: 'running',
        start: at(-60),
        children: [
            {
                id: 'build',
                name: 'Build',
                caption: 'group',
                status: 'running',
                start: at(-60),
                children: Array.from({ length: parts }, (_, index) => ({
                    id: `build/${index + 1}`,
                    name: `Part ${index + 1}`,
                    caption: 'command',
                    status: 'running' as const,
                    start: at(-59 + index),
                    activity: 'Compiling',
                })),
            },
            { id: 'staging', name: 'Staging', caption: 'gate', status: 'needs-person', start: at(-30), gate: { question: 'Deploy 4.2 to staging?' } },
            {
                id: 'production',
                name: 'Production',
                caption: 'gate',
                status: 'needs-person',
                start: at(-20),
                gate: { question: 'Deploy 4.2 to production?' },
            },
        ],
    };

    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <button type="button" onClick={() => setParts((current) => current + 2)} className="rounded-md border border-solid px-2 py-1 text-foreground">
                    Add two sub-steps
                </button>
                <span data-part="sent">{sent.length === 0 ? 'Nothing sent' : `Sent: ${sent.join(', ')}`}</span>
            </div>
            <RunTimeline
                {...args}
                run={run}
                onAnswer={(step, answer) => {
                    args.onAnswer?.(step, answer);
                    setSent((current) => [...current, `${step.name} ${answer}`]);
                }}
            />
        </div>
    );
}

export const GatesUnderAGrowingStep: Story = { args: { onAnswer: fn() }, render: (args) => <Growing {...args} /> };

/**
 * A long run, measured: how long the timeline took to draw first, and how
 * long its last update took, from Add a step to the change on screen.
 */
function Measured({ count, ...args }: RunTimelineProps & { count: number }) {
    const [run, setRun] = useState(() => longTimeline(now, count));
    const started = useRef(performance.now());
    const [timings, setTimings] = useState<{ mount: number | null; update: number | null }>({ mount: null, update: null });

    useLayoutEffect(() => {
        const took = performance.now() - started.current;

        setTimings((current) => (current.mount === null ? { ...current, mount: took } : { ...current, update: took }));
    }, [run]);

    const addStep = () => {
        started.current = performance.now();
        setRun((current) => {
            const steps = current.children!;
            const last = steps[steps.length - 1];
            const at = new Date().toISOString();

            return {
                ...current,
                children: [
                    ...steps.slice(0, -1),
                    { ...last, status: 'done', end: at },
                    {
                        id: `step-${steps.length + 1}`,
                        name: `Step ${steps.length + 1}`,
                        caption: 'stage',
                        status: 'running',
                        start: at,
                        activity: 'Working',
                    },
                ],
            };
        });
    };

    return (
        <div className="flex h-[560px] flex-col gap-2">
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <button type="button" onClick={addStep} className="rounded-md border border-solid px-2 py-1 text-foreground">
                    Add a step
                </button>
                <span data-timing="mount">{timings.mount === null ? '' : `Drawn in ${timings.mount.toFixed(1)} ms`}</span>
                <span data-timing="update">
                    {timings.update === null ? '' : `Last update in ${timings.update.toFixed(1)} ms`}
                </span>
            </div>
            <RunTimeline {...args} run={run} className="min-h-0 flex-1" />
        </div>
    );
}

/**
 * 500 steps in a box of its own: every tenth holds three sub-steps, every
 * 25th was tried again. Tagged `!test`: it is timed in a browser, as jsdom
 * takes over a minute to draw it on a busy machine.
 */
export const ManySteps: Story = { tags: ['!test'], render: (args) => <Measured {...args} count={500} /> };
export const ManyStepsDark: Story = inDark(ManySteps);

/** A run drawn once, measured: how long the timeline took to draw it first. */
function MeasuredOnce({ make, ...args }: RunTimelineProps & { make: () => RunTimelineStep }) {
    const [run] = useState(make);
    const started = useRef(performance.now());
    const [mount, setMount] = useState<number | null>(null);

    useLayoutEffect(() => setMount((current) => current ?? performance.now() - started.current), []);

    return (
        <div className="flex h-[560px] flex-col gap-2">
            <span data-timing="mount" className="text-xs text-muted-foreground">
                {mount === null ? '' : `Drawn in ${mount.toFixed(1)} ms`}
            </span>
            <RunTimeline {...args} run={run} className="min-h-0 flex-1" />
        </div>
    );
}

/** A run whose own steps are `count` running ones. */
const wideRun = (count: number): RunTimelineStep => ({
    id: 'wide',
    name: `A run of ${count} steps`,
    status: 'running',
    start: new Date(now - 60_000).toISOString(),
    children: Array.from({ length: count }, (_, index) => ({
        id: `step-${index + 1}`,
        name: `Step ${index + 1}`,
        caption: 'command',
        status: 'running' as const,
        start: new Date(now - 60_000 + index).toISOString(),
        activity: 'Working',
    })),
});

/** A run whose one step has failed `count` times before. */
const triedOften = (count: number): RunTimelineStep => ({
    id: 'tried',
    name: `A step tried ${count + 1} times`,
    status: 'running',
    start: new Date(now - 60_000).toISOString(),
    children: [
        {
            id: 'build',
            name: 'Build',
            caption: 'stage',
            status: 'running',
            attempt: count + 1,
            start: new Date(now - 1_000).toISOString(),
            earlierAttempts: Array.from({ length: count }, (_, index) => ({
                id: `build#${index + 1}`,
                name: 'Build',
                status: 'failed' as const,
                attempt: index + 1,
                reason: 'The compiler ran out of memory.',
                start: new Date(now - 60_000 + index).toISOString(),
                end: new Date(now - 60_000 + index + 1).toISOString(),
            })),
        },
    ],
});

/**
 * 30,000 running steps: the timeline draws 2,000 of them, and says how many
 * more there are. Tagged `!test`, as ManySteps is: it is timed in a browser.
 */
export const WideRun: Story = { tags: ['!test'], render: (args) => <MeasuredOnce {...args} make={() => wideRun(30_000)} /> };

/**
 * One step with 50,000 earlier attempts: opened, they draw 2,000 at a time.
 * Tagged `!test`: it is timed in a browser.
 */
export const ManyEarlierAttempts: Story = {
    tags: ['!test'],
    render: (args) => <MeasuredOnce {...args} make={() => triedOften(50_000)} />,
};
