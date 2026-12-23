/**
 * The data the run views take. The shapes are generic, not any one app's:
 * an app maps its own records onto them, and a view shows only what the
 * data holds. Nine views are built so far: ./run-tree, which takes
 * `RunNode` and the types it holds, ./branch-graph, which takes a `RunNode`
 * too, ./run-timeline, which takes `RunTimelineStep`, which a `RunNode` serves
 * as, ./time-split, which takes `TimeSlice`s, ./lanes, which takes `RunLane`s,
 * ./handoff, which takes a `RunRelay`, ./sequence, which takes a
 * `RunSequence`, the ./timeline Gantt, which takes `TimelineRow`, and ./inbox,
 * which takes `RunNode`s. The other views are planned, and each type below
 * names the planned view it is for: ./crew and ./fleet are planned, and take
 * `RunNode` too.
 *
 * Every shape is a plain object type (no classes, no enums), so the copy one
 * entry re-exports and the copy another re-exports are the same type to
 * TypeScript, and data built for one view can be passed to another.
 */

/**
 * Where a piece of a run stands.
 *
 * - `not-started`: queued, or not reached yet.
 * - `running`: doing its work now.
 * - `needs-person`: waiting for a person to answer (a gate, an approval).
 * - `waiting`: waiting on something else: another run, a dependency, a slower branch.
 * - `done`: finished as it should.
 * - `failed`: finished in failure.
 * - `stopped`: cancelled before it finished.
 */
export type RunStatus =
    | 'not-started'
    | 'running'
    | 'needs-person'
    | 'waiting'
    | 'done'
    | 'failed'
    | 'stopped';

/**
 * A moment: an ISO 8601 string, milliseconds since the epoch, or a Date. A
 * string with no offset (`2026-12-22 14:03:07`) is UTC, as the grid reads
 * database moments.
 */
export type RunMoment = string | number | Date;

/** How full a worker's context window is, in tokens. */
export type RunContext = {
    used: number;
    limit: number;
};

/** What a handed-on item is, for ./handoff's cards. */
export type RunHandoffItemKind = 'file' | 'source' | 'fact' | 'decision' | 'note';

/** One thing a handoff passed on, for ./handoff's cards. A lost item was meant to pass on and did not, for `reason`. */
export type RunHandoffItem = {
    label: string;
    kind?: RunHandoffItemKind;
    lost?: boolean;
    reason?: string | null;
};

/**
 * Work handed from one piece of a run to another. On a part, `handoff` is the
 * last one it was given: `from` names the part that gave it, by id, in the
 * same data. A view lights a handoff when one it has not seen arrives, and
 * tells handoffs apart by `id`, or without one by `from`, the part it was
 * given to and `at`, never by `text`, which may grow as the giver writes it.
 */
export type RunHandoff = {
    /** Null, as a JSON API may send it, is no id. */
    id?: string | null;
    /** The id of the part that gave it. */
    from?: string | null;
    /** The id of the part it was given to; on a part's own `handoff`, that part. */
    to?: string | null;
    /** What it said. */
    text?: string | null;
    at?: RunMoment | null;
    /** What it passed on, for ./handoff's cards; ./run-tree does not show it. */
    items?: readonly RunHandoffItem[];
};

/** One of a part's latest steps (an event, a tool call), oldest first, for ./inbox, whose cards unfold them; ./run-tree does not show them. A step with no label is left out. */
export type RunStep = {
    id?: string;
    label: string;
    at?: RunMoment | null;
    status?: RunStatus;
};

/**
 * A piece of a run with a status and a time: a node in a tree, a block in a
 * lane, a bar in a timeline, a step in a relay. Only `id`, `name` and
 * `status` are required; a view leaves out what a part does not carry.
 */
export type RunPart = {
    /** Unique among the parts a view is given. */
    id: string;
    name: string;
    status: RunStatus;
    /** A word or two under the name: what the part is (`group`, `command`), or the model a worker runs. */
    caption?: string | null;
    start?: RunMoment | null;
    /** Left out while the part is live: its time then runs to now. */
    end?: RunMoment | null;
    /** The stage's visit, from 1; a badge shows from the second visit. */
    visit?: number | null;
    /** The visit's attempt, from 1; a badge shows from the second attempt. */
    attempt?: number | null;
    /** One line on what it is doing now, or its latest event. */
    activity?: string | null;
    /** Why it failed, stopped or waits, or what it asks a person; a card with one opens it in a dialog. */
    reason?: string | null;
    /** The last handoff it was given. */
    handoff?: RunHandoff | null;
    /** What its own work cost, in the app's currency; a view formats it. */
    cost?: number | null;
    /** The tokens its own work used. */
    tokens?: number | null;
    context?: RunContext | null;
    /** The names of the tools it used. */
    tools?: readonly string[];
    /** Its latest steps, oldest first, for ./inbox, whose cards unfold them. */
    steps?: readonly RunStep[];
};

/**
 * A part of a run that holds parts: the run itself at the root, a group
 * holding its inner stages, a parallel stage holding its branches or items, a
 * branch holding its commands. Children are in order.
 */
export type RunNode = RunPart & {
    children?: readonly RunNode[];
    /**
     * Its children run at the same time (a parallel stage's branches), not
     * one after another (a group's stages). The ./branch-graph view forks a
     * lane here for each child.
     */
    parallel?: boolean;
};

/** A person's answer to a part that needs one. */
export type RunAnswer = 'approve' | 'reject';

/** A way to steer a part: stop it, start it again, or send it a message. */
export type RunSteer =
    | { type: 'stop' }
    | { type: 'retry' }
    | { type: 'message'; text: string };

/* ./lanes ------------------------------------------------------------------ */

/**
 * A lane, for ./lanes: one worker (or run) with its blocks over time. A
 * block's `handoff.from` names the block, in any lane, that handed it work;
 * the view draws that handoff between the two lanes.
 */
export type RunLane = {
    id: string;
    name: string;
    caption?: string | null;
    blocks: readonly RunPart[];
};

/* ./handoff ---------------------------------------------------------------- */

/**
 * A relay, for ./handoff: its steps in order, a column each, and the
 * handoffs between them, each from one step's id to a later step's.
 */
export type RunRelay = {
    /**
     * The run's id. A relay with another id is another run: it is drawn
     * afresh, and its handoffs are history, not news. Without one, a relay
     * that shares no step with the last is another run. Null, as a JSON API
     * may send it, is no id.
     */
    id?: string | null;
    steps: readonly RunPart[];
    handoffs: readonly RunHandoff[];
};

/* ./sequence --------------------------------------------------------------- */

/** Who takes part in a sequence, and who ran a step of a run timeline: a person, a worker (a stage, an agent), a tool (a command), or something outside the run (another run). */
export type SequenceParticipantKind = 'person' | 'worker' | 'tool' | 'external';

/** A column of a sequence diagram, with its lifeline. */
export type SequenceParticipant = {
    id: string;
    name: string;
    kind: SequenceParticipantKind;
    caption?: string | null;
    description?: string | null;
};

/** A box drawn round adjacent messages: sent at the same time, repeated, or tried again. */
export type SequenceFrame = {
    id: string;
    kind: 'parallel' | 'loop' | 'retry';
    label?: string | null;
};

/**
 * A row of a sequence diagram: a call from one participant to another (or to
 * itself), or a reply to a call. `status` defaults to done: a failed message
 * is crossed, a needs-person one is amber, and a running call has no reply yet.
 */
export type SequenceMessage = {
    id: string;
    from: string;
    to: string;
    label: string;
    at?: RunMoment | null;
    kind?: 'call' | 'reply';
    /** The call this replies to. */
    replyTo?: string | null;
    status?: RunStatus;
    /** The frames round it, outermost first. */
    frames?: readonly SequenceFrame[];
    detail?: string | null;
};

/** A sequence diagram's participants and messages, for ./sequence. */
export type RunSequence = {
    participants: readonly SequenceParticipant[];
    messages: readonly SequenceMessage[];
};

/* ./time-split ------------------------------------------------------------- */

/**
 * What a moment of a run was spent on, as ./time-split counts it: a person's
 * turn, a wait on another run, commands running, or the rest of the work.
 * Its own kinds, not statuses: where branches overlap, a moment counts in
 * the first of these it is in (see `TIME_SLICE_KINDS`).
 */
export type TimeSliceKind = 'needs-person' | 'waiting-on-run' | 'commands' | 'working';

/**
 * A share of a run's time, for ./time-split, counted once however many
 * branches overlapped in it. `kind` says what it was spent on and colours
 * it; slices with no kind take the chart colours in order.
 */
export type TimeSlice = {
    id: string;
    name: string;
    /** The time counted so far: up to `growingSince` for a slice still growing. */
    ms: number;
    kind?: TimeSliceKind;
    /**
     * For a slice still growing, such as a person's turn not yet taken, the
     * moment it has been growing since: the view adds the time from then to
     * now as its clock ticks.
     */
    growingSince?: RunMoment | null;
};

/* ./timeline --------------------------------------------------------------- */

/**
 * A row of the ./timeline Gantt: its bars (a stage's visits, a gate's wait,
 * a command's run) and the rows nested under it (a group's stages, a
 * fan-out's items). Row ids are unique across the timeline, and so are bar
 * ids: a later row with an id already used is left out, with the rows under
 * it, and a later bar likewise. A row sent without `bars` has none.
 */
export type TimelineRow = {
    id: string;
    name: string;
    bars: readonly RunPart[];
    children?: readonly TimelineRow[];
};

/* ./run-timeline ----------------------------------------------------------- */

/**
 * Who or what ran a step, in the kinds a sequence's participants take: a
 * person, a worker (a stage's role, and the agent that took it), a tool (a
 * command), or something outside the run (another run). `caption` says
 * more: the agent a worker ran on, or the model.
 */
export type RunActor = {
    name: string;
    kind?: SequenceParticipantKind | null;
    caption?: string | null;
};

/**
 * A gate a person answers: what it asks and, once answered, the answer, who
 * gave it, when and why. It waits while its step needs a person and nobody
 * has answered.
 */
export type RunGate = {
    /** What it asks; a needs-person step's `reason` when left out. */
    question?: string | null;
    answer?: RunAnswer | null;
    /** Who answered. */
    by?: string | null;
    /** When it was answered. */
    at?: RunMoment | null;
    /** Why, in the words of the person who answered. */
    reason?: string | null;
};

/**
 * A step of a run timeline: a node that can also say who ran it, the gate it
 * waited at, and its earlier attempts. A step keeps its id from one attempt
 * to the next: its own fields are its latest attempt's, and each earlier
 * attempt is a step of its own, with an id of its own. A `RunNode` is a step
 * as it is, and a step is a `RunNode`, so one tree serves both views.
 */
export type RunTimelineStep = RunPart & {
    /** Its sub-steps, or the steps of a run it started, in any order: the timeline orders them by start. */
    children?: readonly RunTimelineStep[];
    /** Its children run at the same time (a parallel stage's branches). */
    parallel?: boolean;
    by?: RunActor | null;
    gate?: RunGate | null;
    /** The attempts before this one, oldest first. */
    earlierAttempts?: readonly RunTimelineStep[];
    /** How many attempts it may take, for `Attempt 2 of 3`. */
    maxAttempts?: number | null;
};
