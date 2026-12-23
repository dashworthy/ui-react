import { isKnownStatus, statusLabel } from './status';
import { cutText, dataText, nodeName, plainText } from './text';
import { spanOf, toMs } from './time';
import type { RunSpan } from './time';
import { FOLD_DEPTH, flattenRun, indexRun, rollUpSpan } from './tree';
import type { RunIndex, SpanParts } from './tree';
import type { RunAnswer, RunStatus, RunTimelineStep } from './types';

/**
 * When a step ran, as of `now`: its whole branch's time for a step with
 * steps under it (first start to last end, as the run tree's cards show
 * it), else its own. Null for a step not started. It walks the step's
 * branch: a view reads each step's span from `indexTimeline` instead.
 */
export function stepSpan(step: RunTimelineStep, now: number): RunSpan | null {
    return (step.children?.length ?? 0) > 0 ? rollUpSpan(step, now) : spanOf(step, now);
}

/** Sorts in place by start, those with none last, keeping the order given among equals (sort is stable). */
function sortByStart<Item>(items: Item[], startOf: (item: Item) => number | null): Item[] {
    return items.sort((a, b) => {
        const [first, second] = [startOf(a), startOf(b)];

        if (first === null || second === null) {
            return (first === null ? 1 : 0) - (second === null ? 1 : 0);
        }

        return first - second;
    });
}

/**
 * Steps in the order they started, a branch with no start of its own by the
 * first start under it; steps that started at the same moment (parallel
 * branches) and those not started yet, which come last, keep the order
 * given. The list given is left as it is.
 */
export function orderSteps<Step extends RunTimelineStep>(steps: readonly Step[]): Step[] {
    const starts = new Map(steps.map((step) => [step, stepSpan(step, 0)?.start ?? null] as const));

    return sortByStart([...steps], (step) => starts.get(step)!);
}

/** The attempt a step is on: its own `attempt`, else the one after its earlier attempts. */
export function attemptNumber(step: RunTimelineStep): number {
    return step.attempt ?? (Array.isArray(step.earlierAttempts) ? step.earlierAttempts.length : 0) + 1;
}

/** `Attempt 2 of 3`, or `Attempt 2` when it does not say how many it may take; null on a first attempt. */
export function attemptText(step: RunTimelineStep): string | null {
    const attempt = attemptNumber(step);

    if (attempt <= 1) {
        return null;
    }

    return typeof step.maxAttempts === 'number' ? `Attempt ${attempt} of ${step.maxAttempts}` : `Attempt ${attempt}`;
}

/*
 | The answers a gate knows, in a table with no prototype, read with
 | Object.hasOwn: an answer comes from a host's data, and one named
 | `__proto__` or `constructor` must find nothing.
 */
const ANSWERS: Readonly<Record<string, RunAnswer>> = Object.freeze(
    Object.assign(Object.create(null) as Record<string, RunAnswer>, { approve: 'approve', reject: 'reject' }),
);

/** The words a person reads for each answer a gate knows. */
const ANSWER_WORDS: Readonly<Record<RunAnswer, string>> = { approve: 'Approved', reject: 'Rejected' };

/** The most characters of an answer the view does not know that it shows. */
const OTHER_ANSWER_LENGTH = 40;

/** A gate's answer as given: null for none (left out, null or empty), else the answer as text. */
function givenAnswer(answer: unknown): string | null {
    if (answer === null || answer === undefined || answer === '') {
        return null;
    }

    return typeof answer === 'string' ? answer : String(answer);
}

/** An answer the gate knows, `approve` or `reject`, or null for any other or none. */
function knownAnswer(given: string | null): RunAnswer | null {
    return given !== null && Object.hasOwn(ANSWERS, given) ? ANSWERS[given] : null;
}

/** A gate as the timeline shows it, its moment read. */
export type ShownGate = {
    question: string | null;
    /** `approve` or `reject`; null when nobody has answered, or the answer is one the view does not know. */
    answer: RunAnswer | null;
    /** An answer the view does not know, as given, cut at 40 characters: it was answered, in other words. */
    otherAnswer: string | null;
    by: string | null;
    /** When it was answered, in epoch milliseconds. */
    at: number | null;
    reason: string | null;
    /** True while it waits for an answer: its step needs a person and nobody has answered. */
    waiting: boolean;
};

/** Text from the data (see `dataText`), or null when it makes none. */
const textOrNull = (value: unknown): string | null => dataText(value) || null;

/**
 * The gate a step waits at or waited at: its own `gate`, or for a step that
 * needs a person and carries none, as a run tree's gate does, a gate asking
 * the step's `reason`. Null for a step with neither. Only `approve` and
 * `reject` are answers it knows; an empty answer is none, so the gate still
 * waits, and any other was answered in words the view shows as they are.
 * Its texts are made text (see `dataText`): one that is not a string or a
 * number is none.
 */
export function gateOf(step: RunTimelineStep): ShownGate | null {
    const gate = typeof step.gate === 'object' && step.gate !== null ? step.gate : null;

    if (!gate && step.status !== 'needs-person') {
        return null;
    }

    const given = givenAnswer(gate?.answer);
    const answer = knownAnswer(given);
    const asked = gate?.question;

    return {
        question:
            asked !== undefined && asked !== null
                ? textOrNull(asked)
                : step.status === 'needs-person'
                  ? textOrNull(step.reason)
                  : null,
        answer,
        otherAnswer: given !== null && answer === null ? cutText(given, OTHER_ANSWER_LENGTH) : null,
        by: textOrNull(gate?.by),
        at: toMs(gate?.at),
        reason: textOrNull(gate?.reason),
        waiting: step.status === 'needs-person' && given === null,
    };
}

/**
 * A step's texts as the timeline shows them, each made text once, as the
 * run is indexed (see `dataText`): a string as it is, a number written out,
 * and anything else (null, an object, an Error) as no text. A view draws
 * these, never the data's own values, so nothing a host sends is drawn as
 * an element's child.
 */
export type StepTexts = {
    /** Its name, or its id when it has none (see `nodeName`). */
    readonly name: string;
    readonly caption: string;
    readonly reason: string;
    readonly activity: string;
    /** Who or what ran it, with what it ran on and its kind; null when the data names neither. */
    readonly by: { readonly name: string; readonly caption: string; readonly kind: string } | null;
    /** The handoff it was given: the id of the step that gave it (null for none) and its text; null for no handoff. */
    readonly handoff: { readonly from: string | null; readonly text: string } | null;
};

/** A step's texts (see `StepTexts`). */
export function stepTexts(step: RunTimelineStep): StepTexts {
    const by: unknown = step.by;
    const actor = typeof by === 'object' && by !== null ? (by as Record<string, unknown>) : { name: by };
    const ran = { name: dataText(actor.name), caption: dataText(actor.caption), kind: dataText(actor.kind) };
    const handoff: unknown = step.handoff;
    const handed = typeof handoff === 'object' && handoff !== null ? (handoff as Record<string, unknown>) : null;

    return {
        name: nodeName(step),
        caption: dataText(step.caption),
        reason: dataText(step.reason),
        activity: dataText(step.activity),
        by: ran.name !== '' || ran.caption !== '' ? ran : null,
        handoff:
            handed === null ? null : { from: typeof handed.from === 'string' ? handed.from : null, text: dataText(handed.text) },
    };
}

/**
 * The statuses that open a branch: work under way, a wait, or a failure, so
 * the reader sees where the run is. Read for a status the library knows
 * (#26's normalised status): one it does not know opens nothing.
 */
const OPENING: ReadonlySet<string> = new Set<RunStatus>(['running', 'needs-person', 'waiting', 'failed']);

const isOpening = (status: RunStatus | null): boolean => status !== null && isKnownStatus(status) && OPENING.has(status);

/**
 * True when a step's sub-steps show at first: when it, or a step anywhere
 * under it, is live or failed. A step with no sub-steps has none to show.
 * It walks the step's branch: a view reads `TimelineEntry.opens` instead.
 */
export function opensByDefault(step: RunTimelineStep): boolean {
    return (step.children?.length ?? 0) > 0 && flattenRun(step).some((part) => isOpening(part.status));
}

/**
 * Whether the run has gone on from each step of a list, in order: once a
 * step after it has started, or, for the last, once the list has `ended`
 * (the run is over). The connector under a step is drawn by it.
 */
export function passedSteps(steps: readonly RunTimelineStep[], ended: boolean): boolean[] {
    const passed: boolean[] = new Array<boolean>(steps.length);
    let laterStarted = ended;

    for (let i = steps.length - 1; i >= 0; i -= 1) {
        passed[i] = laterStarted;
        laterStarted ||= steps[i].status !== 'not-started';
    }

    return passed;
}

/** What a screen reader is told of a step when it changes. */
export type StepState = {
    name: string;
    status: RunStatus;
    attempt: number;
    maxAttempts: number | null;
    /** Its visit, from 1. */
    visit: number;
    /** What its gate asks while it waits (empty for no question); null when no gate waits. */
    asks: string | null;
    /** Its gate's answer as given, null for none. */
    answer: string | null;
    answeredBy: string | null;
};

function stateOf(step: RunTimelineStep): StepState {
    const gate = typeof step.gate === 'object' && step.gate !== null ? step.gate : null;
    const shown = gateOf(step);

    return {
        name: nodeName(step),
        status: step.status,
        attempt: attemptNumber(step),
        maxAttempts: step.maxAttempts ?? null,
        visit: typeof step.visit === 'number' && Number.isFinite(step.visit) ? step.visit : 1,
        asks: shown !== null && shown.waiting ? (shown.question ?? '') : null,
        answer: givenAnswer(gate?.answer),
        answeredBy: textOrNull(gate?.by),
    };
}

/** The state of the run and of every step under it (not their earlier attempts), by id, the run first. */
export function stepStates(run: RunTimelineStep): Map<string, StepState> {
    return new Map(flattenRun(run).map((step: RunTimelineStep) => [step.id, stateOf(step)]));
}

function answerText(state: StepState): string {
    const known = knownAnswer(state.answer);
    const answer = known === null ? 'Answered' : ANSWER_WORDS[known];

    return state.answeredBy ? `${answer} by ${state.answeredBy}` : answer;
}

/** How many changes the live region reads out at once, and how long each may be (#26's S7). */
const ANNOUNCED = 3;
const ANNOUNCED_LENGTH = 200;

/** What a step's change says, or null when it says nothing. */
function sentenceOf(state: StepState, was: StepState | undefined): string | null {
    if (state.answer !== null && was?.answer !== state.answer) {
        return `${state.name}: ${answerText(state)}.`;
    }

    if (was !== undefined && state.asks !== null && (state.visit !== was.visit || state.attempt !== was.attempt)) {
        const moved = [
            state.attempt !== was.attempt ? `attempt ${state.attempt}` : null,
            state.visit !== was.visit ? `visit ${state.visit}` : null,
        ].filter((part) => part !== null);
        const question = state.asks === '' ? '.' : `: ${state.asks}${/[.?!…]$/.test(state.asks) ? '' : '.'}`;

        return `${state.name} asks again (${moved.join(', ')})${question}`;
    }

    if (was === undefined ? state.status !== 'not-started' : was.status !== state.status) {
        const attempt =
            was !== undefined && state.attempt > was.attempt
                ? `, attempt ${state.attempt}${state.maxAttempts !== null ? ` of ${state.maxAttempts}` : ''}`
                : '';

        return `${state.name}: ${statusLabel(state.status)}${attempt}.`;
    }

    return null;
}

/** The ids of the steps whose change between two of a run's states says something (see `describeChanges`). */
export function changedSteps(before: ReadonlyMap<string, StepState>, after: ReadonlyMap<string, StepState>): string[] {
    const changed: string[] = [];

    after.forEach((state, id) => {
        if (sentenceOf(state, before.get(id)) !== null) {
            changed.push(id);
        }
    });

    return changed;
}

/**
 * What changed between two of a run's states, in words, for a polite live
 * region: each step whose status changed, with its new status; a gate just
 * answered, with the answer and who gave it; a waiting gate that asks again
 * on its next visit or attempt, with its question; a step tried again, with
 * its attempt; and a step that arrived already under way. A step that
 * arrives only queued, and a clock's tick, say nothing. Empty when nothing
 * changed. `also` names steps that changed and came back between the two
 * (a view that gathers a second of changes into one): each says its status
 * as it now is. It reads out the first three changes, each cut to 200
 * characters and without bidirectional controls, then how many more, so
 * one update cannot flood a screen reader.
 */
export function describeChanges(
    before: ReadonlyMap<string, StepState>,
    after: ReadonlyMap<string, StepState>,
    also: ReadonlySet<string> = new Set(),
): string {
    const sentences: string[] = [];

    after.forEach((state, id) => {
        const sentence = sentenceOf(state, before.get(id)) ?? (also.has(id) ? `${state.name}: ${statusLabel(state.status)}.` : null);

        if (sentence !== null) {
            sentences.push(sentence);
        }
    });

    const more = sentences.length - ANNOUNCED;
    const said = sentences.slice(0, ANNOUNCED).map((sentence) => cutText(plainText(sentence), ANNOUNCED_LENGTH));

    return [...said, ...(more > 0 ? [`And ${more} more.`] : [])].join(' ');
}

/**
 * How deep a step opens its sub-steps by itself: one this many levels under
 * the run (its own steps are 1), or less, opens when something under it
 * runs, waits or failed, and again when a step under it comes to need a
 * person or fail. Deeper, a reader opens it. A live chain otherwise opens
 * every level down to its live leaf.
 */
export const AUTO_OPEN_DEPTH = 8;

/** A step of a timeline's index: the step, where it sits, and what its branch adds up to. */
export type TimelineEntry = {
    readonly step: RunTimelineStep;
    /**
     * What the view opens and selects it by, never a bare id: JSON of its id
     * among the run's own steps (`["build"]`), or under an earlier attempt,
     * of that attempt's id and its own (`["test#1","test/build"]`), as an
     * attempt's steps often keep the ids of the live attempt's. Ids are
     * unique within each, and an attempt's id among attempts.
     */
    readonly key: string;
    /** How far under the run it sits: 1 for the run's own steps; an earlier attempt sits one under its step. */
    readonly depth: number;
    /** The key of the step it is under, or of the step it is an earlier attempt of; null for the run. */
    readonly parent: string | null;
    /** Its texts, made text once (see `StepTexts`). */
    readonly texts: StepTexts;
    /** Its gate, read once (see `gateOf`). */
    readonly gate: ShownGate | null;
    /** The key of the run's own step it is under, its own for one of those; null for the run. */
    readonly top: string | null;
    /** True for an earlier attempt and every step under one: history, which the view does not act on. */
    readonly history: boolean;
    /** Its sub-steps the index keeps (the first of any that share an id), in the order they started. */
    readonly children: readonly TimelineEntry[];
    /** Its earlier attempts, oldest first: none for an earlier attempt itself, nor for the run. */
    readonly attempts: readonly TimelineEntry[];
    /** For an earlier attempt: which attempt it was. */
    readonly attempt: number | null;
    /** How many steps are under it. */
    readonly size: number;
    /** How many entries are under it: its sub-steps and its earlier attempts, with all that is under each. */
    readonly nested: number;
    /** The most urgent status under it, not its own, or null with nothing under it. */
    readonly urgent: RunStatus | null;
    /** What its branch's time is made of: `spanAt(entry.span, now)` is its span as of now. */
    readonly span: SpanParts;
    /** True when its sub-steps show at first: it, or a step under it, runs, waits or failed. */
    readonly opens: boolean;
    /** The keys of the steps over it, down to `AUTO_OPEN_DEPTH`, that open again when it comes to need a person or fail. */
    readonly openers: readonly string[];
};

/**
 * A run in one pass, for the timeline: each step and each earlier attempt,
 * with where it sits and what its branch adds up to, and each list of
 * steps in the order they started, so a view reads a step's span, whether
 * it opens and its top-level step in one step, and orders each list once
 * per run, never on a tick.
 */
export type TimelineIndex = {
    /** The run's own index (#26's `indexRun`): its steps, without their earlier attempts, and their counts. */
    readonly run: RunIndex;
    readonly root: TimelineEntry;
    /** Every entry by key: the run's own steps first, then the earlier attempts'. */
    readonly entries: ReadonlyMap<string, TimelineEntry>;
    /** The keys of the steps that open by themselves, down to `AUTO_OPEN_DEPTH`. */
    readonly autoOpen: readonly string[];
    /** The run's own steps that need a person or failed, by key, with that status. */
    readonly alerts: ReadonlyMap<string, RunStatus>;
    /** Each step's name by id, the first of any that share one, for the step that gave a handoff. */
    readonly names: ReadonlyMap<string, string>;
    /** By step id, the key of its first step: the run's own first, then the earlier attempts'. */
    readonly keys: ReadonlyMap<string, string>;
    /** The state of the run and of each of its own steps, for the announcer (see `describeChanges`). */
    readonly states: ReadonlyMap<string, StepState>;
    /** True while the run's time runs to now. */
    readonly live: boolean;
};

type MutableEntry = {
    -readonly [K in keyof TimelineEntry]: K extends 'children' | 'attempts' ? TimelineEntry[] : TimelineEntry[K];
};

const NO_OPENERS: readonly string[] = [];

const hasAttempts = (step: RunTimelineStep) => Array.isArray(step.earlierAttempts) && step.earlierAttempts.length > 0;

const isStep = (step: unknown): step is RunTimelineStep => typeof step === 'object' && step !== null;

/**
 * Indexes a run for the timeline in one walk, with no recursion: the run's
 * own steps through #26's `indexRun`, and then each earlier attempt, with
 * what is under it, the same way, each in a scope of its own. Each id keeps
 * its first step in its scope, and each earlier attempt's id its first
 * attempt; a later one is left out, with what is under it.
 */
export function indexTimeline(run: RunTimelineStep): TimelineIndex {
    const main = indexRun(run);
    const entries = new Map<string, MutableEntry>();
    const names = new Map<string, string>();
    const keys = new Map<string, string>();
    const states = new Map<string, StepState>();
    const autoOpen: string[] = [];
    const alerts = new Map<string, RunStatus>();
    const owners: MutableEntry[] = [];
    const lists: TimelineEntry[][] = [];
    /* Every entry as it is made, with the one it is under: each comes after that one. */
    const order: [MutableEntry, MutableEntry | null][] = [];

    /*
     | Takes one scope in: the run, or an earlier attempt and what is under
     | it. Its index lists each node after its parent, so each entry finds
     | its parent made.
     */
    const take = (index: RunIndex, scope: string | null, owner: MutableEntry | null, attempt: number | null): MutableEntry => {
        const made = new Map<string, MutableEntry>();
        let first: MutableEntry | null = null;

        for (const [id, indexed] of index.nodes) {
            const step = indexed.node as RunTimelineStep;
            const parent = indexed.parent === null ? null : made.get(indexed.parent)!;
            const key = JSON.stringify(scope === null ? [id] : [scope, id]);
            const depth = (owner === null ? 0 : owner.depth + 1) + indexed.depth;
            const history = owner !== null;
            const opens = indexed.children.length > 0 && (isOpening(step.status) || isOpening(indexed.urgent));
            const top = history ? owner.top : depth === 0 ? null : depth === 1 ? key : parent!.top;
            const openers =
                history || parent === null
                    ? NO_OPENERS
                    : parent.depth >= 1 && parent.depth <= AUTO_OPEN_DEPTH
                      ? [...parent.openers, parent.key]
                      : parent.openers;
            const entry: MutableEntry = {
                step,
                key,
                depth,
                parent: (parent ?? owner)?.key ?? null,
                texts: stepTexts(step),
                gate: gateOf(step),
                top,
                history,
                children: [],
                attempts: [],
                attempt: parent === null ? attempt : null,
                size: indexed.size,
                nested: 0,
                urgent: indexed.urgent,
                span: indexed.span,
                opens,
                openers,
            };

            made.set(id, entry);
            first ??= entry;
            parent?.children.push(entry);
            order.push([entry, parent ?? owner]);

            if (!entries.has(key)) {
                entries.set(key, entry);
            }

            if (!names.has(id)) {
                names.set(id, entry.texts.name);
            }

            if (!keys.has(id)) {
                keys.set(id, key);
            }

            if (indexed.children.length > 1) {
                lists.push(entry.children);
            }

            if (!history) {
                states.set(id, stateOf(step));

                if (depth >= 1 && depth <= AUTO_OPEN_DEPTH && opens) {
                    autoOpen.push(key);
                }

                if (depth >= 1 && (step.status === 'needs-person' || step.status === 'failed')) {
                    alerts.set(key, step.status);
                }
            }

            if (parent !== null && hasAttempts(step)) {
                owners.push(entry);
            }
        }

        return first!;
    };

    const root = take(main, null, null, null);
    const seenAttempts = new Set<string>();

    for (let i = 0; i < owners.length; i += 1) {
        const owner = owners[i];
        const earlier = owner.step.earlierAttempts!;

        for (let position = 0; position < earlier.length; position += 1) {
            const each = earlier[position];

            if (!isStep(each) || seenAttempts.has(each.id)) {
                continue;
            }

            seenAttempts.add(each.id);
            owner.attempts.push(take(indexRun(each), each.id, owner, typeof each.attempt === 'number' ? each.attempt : position + 1));
        }
    }

    for (const list of lists) {
        sortByStart(list, (entry) => entry.span.start);
    }

    // Back up, the last made first: what is under an entry is counted before the entry is taken in.
    for (let i = order.length - 1; i >= 0; i -= 1) {
        const [entry, over] = order[i];

        if (over !== null) {
            over.nested += 1 + entry.nested;
        }
    }

    const rootSpan = root.span;

    return {
        run: main,
        root,
        entries,
        autoOpen,
        alerts,
        names,
        keys,
        states,
        live: rootSpan.start !== null && rootSpan.live,
    };
}

/**
 * How many steps a view draws at a time, as the run tree's `CARD_BUDGET`:
 * a wide run, or a step with many earlier attempts, draws this many, and
 * says how many more there are. A tick costs about what is drawn, so this
 * keeps it short however wide the run.
 */
export const STEP_BUDGET = 2_000;

/** The key of one of a step's lists, for how much of it is drawn: `steps` its sub-steps, `attempts` its earlier attempts. */
export const listKey = (kind: 'steps' | 'attempts' | 'from', key: string): string => JSON.stringify([kind, key]);

/** The lists a view has open (see `listKey`): the keys of the steps whose sub-steps, and whose earlier attempts, show. */
export type OpenLists = {
    readonly steps: ReadonlySet<string>;
    readonly attempts: ReadonlySet<string>;
};

/** What a view draws (see `drawnCounts`): how many of each open list's entries, by `listKey`, and the key of every entry drawn. */
export type DrawnLists = {
    readonly counts: ReadonlyMap<string, number>;
    readonly keys: ReadonlySet<string>;
};

/**
 * How many of each open list's entries a view draws, by `listKey`, and
 * which entries those are: breadth
 * first from the list at the top, every list draws what is left of
 * `STEP_BUDGET`, and as many more as the person asked for in it (`more`).
 * A list it reaches with none left draws none: its step shows it folded,
 * with its count. A step `FOLD_DEPTH` levels or more under the one the
 * drawing hangs from (`base`, the depth over its first level) opens nothing
 * in place. It walks only what it draws, so it costs about what is drawn,
 * however wide or deep the run.
 */
export function drawnCounts(
    top: readonly TimelineEntry[],
    topKey: string,
    open: OpenLists,
    more: ReadonlyMap<string, number>,
    base: number,
): DrawnLists {
    const counts = new Map<string, number>();
    const queue: TimelineEntry[] = [];
    let left = STEP_BUDGET;

    const draw = (key: string, entries: readonly TimelineEntry[]) => {
        const shared = Math.min(entries.length, left);
        const count = Math.min(entries.length, shared + (more.get(key) ?? 0));

        left -= shared;
        counts.set(key, count);

        for (let i = 0; i < count; i += 1) {
            queue.push(entries[i]);
        }
    };

    draw(topKey, top);

    for (let at = 0; at < queue.length; at += 1) {
        const entry = queue[at];

        if (entry.depth - base >= FOLD_DEPTH) {
            continue;
        }

        if (entry.attempt === null && entry.attempts.length > 0 && open.attempts.has(entry.key)) {
            draw(listKey('attempts', entry.key), entry.attempts);
        }

        if (entry.children.length > 0 && open.steps.has(entry.key)) {
            draw(listKey('steps', entry.key), entry.children);
        }
    }

    return { counts, keys: new Set(queue.map((entry) => entry.key)) };
}
