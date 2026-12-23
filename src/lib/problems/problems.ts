import { markHiddenCharacters } from '../hidden-characters';
import type {
    Problem,
    ProblemCounts,
    ProblemErrorBag,
    ProblemErrorValue,
    ProblemGroup,
    ProblemLineMarker,
    ProblemLocation,
    ProblemSeverity,
    ProblemTarget,
} from './types';

/**
 * Whether an entry of a host's list is a problem at all: an object. Problems that arrive as JSON, or from a map that
 * returns null for a row it skips, can hold null, numbers, strings or holes; the list and the line markers leave those out.
 */
export function isProblem(value: unknown): value is Problem {
    return typeof value === 'object' && value !== null;
}

/**
 * A problem's severity as the list shows and counts it: `warning` only when it says so, and
 * `error` for any other level or none (problems that arrive as JSON are not checked by the
 * types), the safe side, as an error stops a save.
 */
export function severityOf(problem: { readonly severity?: unknown }): ProblemSeverity {
    return problem.severity === 'warning' ? 'warning' : 'error';
}

/** How deep `problemsFromErrors` walks a nested bag, in path segments; a message deeper than this is left out. */
const MAX_DEPTH = 32;

const isPlainObject = (value: unknown): value is Readonly<Record<string, unknown>> => {
    if (typeof value !== 'object' || value === null) return false;

    const prototype = Object.getPrototypeOf(value);

    return prototype === Object.prototype || prototype === null;
};

/** A container the walk goes into: a plain object, or an array. */
const isContainer = (value: unknown): value is object => isPlainObject(value) || Array.isArray(value);

/** A message: text that is not empty. */
const isMessage = (value: unknown): value is string => typeof value === 'string' && value !== '';

/**
 * Turns an error bag, such as Inertia's `errors`, into problems, in the bag's order. A bag may be an
 * object or an array. A named error bag's nesting, `{ createFlow: { name: '…' } }`, is walked into
 * dotted paths, `createFlow.name`, and so is an object inside an array, with its index as a segment:
 * `{ stages: [{ name: '…' }] }` gives `stages.0.name`. An array's messages are each a problem at the
 * array's own path. So a bag that is an array, `['The flow could not be saved.']`, gives problems at
 * the path `''`, which is about the whole and is not resolved, and a GraphQL error list,
 * `[{ message: '…' }]`, gives `0.message`. Only messages that are text are kept.
 *
 * `resolve` says where each path is; a path it does not know (it answers `null` or `undefined`)
 * gives a problem about the whole, so no error is dropped. A path with several messages gives a
 * problem for each. Each problem's id is its path and its place among the path's messages, as
 * JSON: `["name",0]`.
 *
 * So that a failed save never says No problems, two more problems, about the whole, can follow:
 * - the bag is walked 32 levels deep; the messages deeper than that are counted in one problem,
 *   "3 more errors are nested too deep to show.", with the id `["too-deep"]`. An array 32 levels
 *   deep is still read for its messages, which are at its own path; only what is inside it is too deep;
 * - a bag that gives no problem, but is or holds a value that is not a message (a number, `true` or
 *   `false`, an empty string, a date, or a bag that is a string), gives "The server refused this,
 *   with errors that cannot be shown.", with the id `["refused"]`. A bag that is or holds nothing but
 *   null, undefined and empty objects or arrays gives none.
 *
 * An object met a second time, in a cycle or shared under two keys, is walked once, under its first
 * path, so that a bag built in code cannot make the walk grow without end.
 */
export function problemsFromErrors(
    errors: ProblemErrorBag | readonly ProblemErrorValue[],
    resolve: (path: string) => ProblemLocation | null | undefined,
): Problem[] {
    const problems: Problem[] = [];
    const places = new Map<string, number>();
    const located = new Map<string, ProblemLocation>();
    const walked = new Set<object>();
    let tooDeep = 0;
    let refused = false;
    // An explicit stack, not recursion, so no depth of bag can overflow the call stack. Each
    // container's entries go on in reverse, so they come off in its order.
    const stack: { path: string; value: unknown; depth: number }[] = [];
    const join = (prefix: string, key: string) => (prefix === '' ? key : `${prefix}.${key}`);
    const walk = (container: object, prefix: string, depth: number) => {
        walked.add(container);

        if (Array.isArray(container)) {
            // Messages in an array are at the array's path; an object or array in it is one level down.
            for (let index = container.length - 1; index >= 0; index -= 1) {
                const value: unknown = container[index];

                stack.push({ path: isContainer(value) ? join(prefix, String(index)) : prefix, value, depth });
            }

            return;
        }

        const entries = Object.entries(container);

        for (let index = entries.length - 1; index >= 0; index -= 1) {
            const [key, value] = entries[index];

            stack.push({ path: join(prefix, key), value, depth });
        }
    };
    /** Counts the messages in a container too deep to walk into, each container once. */
    const count = (container: object) => {
        const below: object[] = [container];

        while (below.length > 0) {
            const next = below.pop()!;

            if (walked.has(next)) continue;
            walked.add(next);

            for (const value of Array.isArray(next) ? next : Object.values(next)) {
                if (isContainer(value)) below.push(value);
                else if (isMessage(value)) tooDeep += 1;
            }
        }
    };

    if (isContainer(errors)) walk(errors, '', 1);
    else refused = errors !== null && errors !== undefined;

    while (stack.length > 0) {
        const { path, value, depth } = stack.pop()!;

        if (isContainer(value)) {
            if (walked.has(value)) continue;

            if (depth < MAX_DEPTH) {
                walk(value, path, depth + 1);
            } else if (Array.isArray(value)) {
                // An array's messages are at its own path, no deeper than it, so they are kept; only the
                // objects and arrays inside it are too deep.
                walked.add(value);

                for (let index = value.length - 1; index >= 0; index -= 1) {
                    const item: unknown = value[index];

                    if (isContainer(item)) count(item);
                    else stack.push({ path, value: item, depth });
                }
            } else {
                count(value);
            }

            continue;
        }

        if (!isMessage(value)) {
            refused ||= value !== null && value !== undefined;
            continue;
        }

        // Only these four, so a resolver that answers a wider object cannot replace the message, id or path.
        // The path '', a message in a bag that is an array, is the whole, so it is not resolved.
        if (!located.has(path)) located.set(path, (path === '' ? undefined : resolve(path)) ?? {});

        const { target, field, line, severity } = located.get(path)!;
        // The place among the messages at this path so far, as a flat and a nested path can be the same.
        const place = places.get(path) ?? 0;

        places.set(path, place + 1);
        problems.push({
            // JSON, so that no other path and place can give the same id, as `${path}#${place}` could.
            id: JSON.stringify([path, place]),
            path,
            severity: severityOf({ severity }),
            message: value,
            ...(target === undefined ? {} : { target }),
            ...(field === undefined ? {} : { field }),
            ...(line === undefined ? {} : { line }),
        });
    }

    if (tooDeep > 0) {
        problems.push({
            id: JSON.stringify(['too-deep']),
            severity: 'error',
            message: tooDeep === 1 ? '1 more error is nested too deep to show.' : `${tooDeep} more errors are nested too deep to show.`,
        });
    }

    if (problems.length === 0 && refused) {
        problems.push({ id: JSON.stringify(['refused']), severity: 'error', message: 'The server refused this, with errors that cannot be shown.' });
    }

    return problems;
}

/**
 * A group's key: the target's kind and id, as JSON so that a colon in one cannot join two, as a
 * node and an edge can share an id when they come from separate tables.
 */
const targetKey = (target: ProblemTarget) => `target:${JSON.stringify([typeof target.kind === 'string' ? target.kind : '', target.id])}`;

/**
 * Groups problems by the element each is about, its kind and id, in the order each element first appears, so the
 * host's order holds; within a group, the problems keep their order. Problems about the whole
 * form one group, placed where the first of them is.
 */
export function groupProblems(problems: readonly Problem[]): ProblemGroup[] {
    const groups = new Map<string, ProblemGroup>();

    for (const [index, problem] of problems.entries()) {
        // A target whose id is not a string cannot be matched with another, so it has a group of its own.
        const key = !problem.target ? 'whole' : typeof problem.target.id === 'string' ? targetKey(problem.target) : `target#${index}`;
        const group = groups.get(key) ?? { key, target: problem.target, problems: [] };

        group.problems.push(problem);
        groups.set(key, group);
    }

    return [...groups.values()];
}

/** Counts the problems, and those of each severity, as `severityOf` reads it. */
export function countProblems(problems: readonly Problem[]): ProblemCounts {
    const warnings = problems.filter((problem) => severityOf(problem) === 'warning').length;

    return { total: problems.length, errors: problems.length - warnings, warnings };
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * `No problems`; `2 errors` or `1 warning` when there is one kind, as warnings alone do not stop a
 * save; or `3 problems: 2 errors, 1 warning` when there are both.
 */
export function problemsSummary({ total, errors, warnings }: ProblemCounts): string {
    if (total === 0) return 'No problems';
    if (warnings === 0) return plural(total, 'error');
    if (errors === 0) return plural(total, 'warning');

    return `${plural(total, 'problem')}: ${plural(errors, 'error')}, ${plural(warnings, 'warning')}`;
}

/** A problem's line, when it is a whole number from 1; anything else from JSON or a cast is no line. */
export function lineOf(problem: Pick<Problem, 'line'>): number | undefined {
    const { line } = problem;

    return Number.isSafeInteger(line) && line! >= 1 ? line : undefined;
}

/** A piece of a problem's text: a string, or a finite number as its digits; anything else from JSON or a cast is ''. */
const textOf = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : '');

/**
 * The line markers for the problems that have a line, a whole number from 1, in their order, each message led by its
 * field: the `{ line, severity, message }` a text view marks its lines with. Each message goes through
 * markHiddenCharacters, as the list's text does, so it shows the characters that draw as nothing and is at most 500
 * characters long. A field or message that is not text counts as none, and a problem with neither gives no marker.
 */
export function problemLineMarkers(problems: readonly Problem[]): ProblemLineMarker[] {
    return problems.filter(isProblem).flatMap((problem) => {
        const line = lineOf(problem);
        const message = [textOf(problem.field), textOf(problem.message)].filter(Boolean).join(': ');

        return line === undefined || message === '' ? [] : [{ line, severity: severityOf(problem), message: markHiddenCharacters(message) }];
    });
}
