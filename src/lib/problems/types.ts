/** How bad a problem is: an error stops a save, a warning does not. */
export type ProblemSeverity = 'error' | 'warning';

/**
 * The element a problem is about, as the host names it: a node, an edge, a field of a form.
 * Problems with the same `kind` and `id` are listed together.
 */
export type ProblemTarget = {
    /** Unique among the targets of its kind; what `onSelect` gives back so the host can select or focus it. */
    id: string;
    /** What the element is, shown before its label: `Stage`, `Route`, `Field`. */
    kind?: string;
    /** The element's own name: `review`, `review → ship`. */
    label: string;
};

/** One thing wrong. */
export type Problem = {
    /** The host's own key for it, such as a database id. The list keys its rows by place, so it need not be unique. */
    id?: string;
    severity: ProblemSeverity;
    message: string;
    /** The element it is about. Leave it out for a problem about the whole (the flow, the document). */
    target?: ProblemTarget;
    /** Which of the element's fields, shown before the message: `To`, `Prompt`. */
    field?: string;
    /** The error bag's path it came from, such as `stages.2.routes.0.to`. */
    path?: string;
    /** Its line in the document's text, from 1, for a text view's line markers. */
    line?: number;
};

/** Where a resolver puts an error bag's path. */
export type ProblemLocation = Pick<Problem, 'target' | 'field' | 'line'> & {
    /** `error` when left out, as an error bag holds errors. */
    severity?: ProblemSeverity;
};

/**
 * An error bag as Inertia hands it to a page: each dotted path to its message, or its messages.
 * `problemsFromErrors` also takes a bag that is an array of messages or objects. A
 * named error bag nests a level, `{ createFlow: { name: '…' } }`, which is walked to `createFlow.name`;
 * an object in an array, `{ stages: [{ name: '…' }] }`, is walked to `stages.0.name`.
 */
export type ProblemErrorBag = { readonly [path: string]: ProblemErrorValue };

/** What a path of an error bag holds: a message, messages, or more of the bag. */
export type ProblemErrorValue = string | readonly ProblemErrorValue[] | ProblemErrorBag | null | undefined;

/** A text view's marker on a line: the shape `problemLineMarkers` gives. */
export type ProblemLineMarker = {
    line: number;
    severity: ProblemSeverity;
    message: string;
};

/** The problems about one element, or about the whole when `target` is undefined. */
export type ProblemGroup = {
    /** Stable while the element has problems: `target:["<kind>","<id>"]`, or `whole`. A target whose id is not a string has a group of its own. */
    key: string;
    target?: ProblemTarget;
    problems: Problem[];
};

/** How many problems, and how many of each severity. */
export type ProblemCounts = {
    total: number;
    errors: number;
    warnings: number;
};
