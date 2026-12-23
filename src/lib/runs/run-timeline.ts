import { statusLabel } from './status';
import { spanOf, toMs } from './time';
import type { RunSpan } from './time';
import { flattenRun, rollUpSpan } from './tree';
import type { RunAnswer, RunStatus, RunTimelineStep } from './types';

/**
 * When a step ran, as of `now`: its whole branch's time for a step with
 * steps under it (first start to last end, as the run tree's cards show
 * it), else its own. Null for a step not started.
 */
export function stepSpan(step: RunTimelineStep, now: number): RunSpan | null {
    return (step.children?.length ?? 0) > 0 ? rollUpSpan(step, now) : spanOf(step, now);
}

/**
 * Steps in the order they started, a branch with no start of its own by the
 * first start under it; steps that started at the same moment (parallel
 * branches) and those not started yet, which come last, keep the order
 * given. The list given is left as it is.
 */
export function orderSteps<Step extends RunTimelineStep>(steps: readonly Step[]): Step[] {
    const starts = new Map(steps.map((step) => [step, stepSpan(step, 0)?.start ?? null] as const));

    return [...steps].sort((a, b) => {
        const [first, second] = [starts.get(a)!, starts.get(b)!];

        if (first === null || second === null) {
            return (first === null ? 1 : 0) - (second === null ? 1 : 0);
        }

        return first - second;
    });
}

/** The attempt a step is on: its own `attempt`, else the one after its earlier attempts. */
export function attemptNumber(step: RunTimelineStep): number {
    return step.attempt ?? (step.earlierAttempts?.length ?? 0) + 1;
}

/** `Attempt 2 of 3`, or `Attempt 2` when it does not say how many it may take; null on a first attempt. */
export function attemptText(step: RunTimelineStep): string | null {
    const attempt = attemptNumber(step);

    if (attempt <= 1) {
        return null;
    }

    return typeof step.maxAttempts === 'number' ? `Attempt ${attempt} of ${step.maxAttempts}` : `Attempt ${attempt}`;
}

/** A gate as the timeline shows it, its moment read. */
export type ShownGate = {
    question: string | null;
    answer: RunAnswer | null;
    by: string | null;
    /** When it was answered, in epoch milliseconds. */
    at: number | null;
    reason: string | null;
    /** True while it waits for an answer: its step needs a person and nobody has answered. */
    waiting: boolean;
};

/**
 * The gate a step waits at or waited at: its own `gate`, or for a step that
 * needs a person and carries none, as a run tree's gate does, a gate asking
 * the step's `reason`. Null for a step with neither.
 */
export function gateOf(step: RunTimelineStep): ShownGate | null {
    const gate = step.gate;

    if (!gate && step.status !== 'needs-person') {
        return null;
    }

    const answer = gate?.answer ?? null;

    return {
        question: gate?.question ?? (step.status === 'needs-person' ? (step.reason ?? null) : null),
        answer,
        by: gate?.by ?? null,
        at: toMs(gate?.at),
        reason: gate?.reason ?? null,
        waiting: step.status === 'needs-person' && answer === null,
    };
}

/** The statuses that open a branch: work under way, a wait, or a failure, so the reader sees where the run is. */
const OPENING: ReadonlySet<RunStatus> = new Set(['running', 'needs-person', 'waiting', 'failed']);

/**
 * True when a step's sub-steps show at first: when it, or a step anywhere
 * under it, is live or failed. A step with no sub-steps has none to show.
 */
export function opensByDefault(step: RunTimelineStep): boolean {
    return (step.children?.length ?? 0) > 0 && flattenRun(step).some((part) => OPENING.has(part.status));
}

/**
 * Whether the run has gone on from each step of a list, in order: once a
 * step after it has started, or, for the last, once the list has `ended`
 * (the run is over). The connector under a step is drawn by it.
 */
export function passedSteps(steps: readonly RunTimelineStep[], ended: boolean): boolean[] {
    let laterStarted = ended;

    return [...steps]
        .reverse()
        .map((step) => {
            const passed = laterStarted;

            laterStarted ||= step.status !== 'not-started';

            return passed;
        })
        .reverse();
}

/** What a screen reader is told of a step when it changes. */
export type StepState = {
    name: string;
    status: RunStatus;
    attempt: number;
    maxAttempts: number | null;
    answer: RunAnswer | null;
    answeredBy: string | null;
};

/** The state of the run and of every step under it (not their earlier attempts), by id, the run first. */
export function stepStates(run: RunTimelineStep): Map<string, StepState> {
    return new Map(
        flattenRun(run).map((step: RunTimelineStep) => [
            step.id,
            {
                name: step.name,
                status: step.status,
                attempt: attemptNumber(step),
                maxAttempts: step.maxAttempts ?? null,
                answer: step.gate?.answer ?? null,
                answeredBy: step.gate?.by ?? null,
            },
        ]),
    );
}

function answerText(state: StepState): string {
    const answer = state.answer === 'approve' ? 'Approved' : 'Rejected';

    return state.answeredBy ? `${answer} by ${state.answeredBy}` : answer;
}

/**
 * What changed between two of a run's states, in words, for a polite live
 * region: each step whose status changed, with its new status; a gate just
 * answered, with the answer and who gave it; a step tried again, with its
 * attempt; and a step that arrived already under way. A step that arrives
 * only queued, and a clock's tick, say nothing. Empty when nothing changed.
 */
export function describeChanges(before: ReadonlyMap<string, StepState>, after: ReadonlyMap<string, StepState>): string {
    const sentences: string[] = [];

    after.forEach((state, id) => {
        const was = before.get(id);

        if (state.answer !== null && was?.answer !== state.answer) {
            sentences.push(`${state.name}: ${answerText(state)}.`);
        } else if (was === undefined ? state.status !== 'not-started' : was.status !== state.status) {
            const attempt =
                was !== undefined && state.attempt > was.attempt
                    ? `, attempt ${state.attempt}${state.maxAttempts !== null ? ` of ${state.maxAttempts}` : ''}`
                    : '';

            sentences.push(`${state.name}: ${statusLabel(state.status)}${attempt}.`);
        }
    });

    return sentences.join(' ');
}
