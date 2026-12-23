import { markHiddenCharacters } from '../hidden-characters';
import type {
    Problem,
    ProblemCounts,
    ProblemErrorBag,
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

/**
 * Turns an error bag, such as Inertia's `errors`, into problems, in the bag's order. A named error
 * bag's nesting, `{ createFlow: { name: '…' } }`, is walked into dotted paths, `createFlow.name`,
 * up to 32 levels deep. Only messages that are text are kept; any other value is skipped.
 *
 * `resolve` says where each path is; a path it does not know (it answers `null` or `undefined`)
 * gives a problem about the whole, so no error is dropped. A path with several messages gives a
 * problem for each. Each problem's id is its path and its place among the path's messages, as
 * JSON: `["name",0]`.
 */
export function problemsFromErrors(
    errors: ProblemErrorBag,
    resolve: (path: string) => ProblemLocation | null | undefined,
): Problem[] {
    const problems: Problem[] = [];
    const places = new Map<string, number>();
    const walked = new Set<object>();
    // An explicit stack, not recursion, so no depth of bag can overflow the call stack. Each bag's
    // entries go on in reverse, so they come off in its order.
    const stack: { path: string; value: unknown; depth: number }[] = [];
    const walk = (bag: Readonly<Record<string, unknown>>, prefix: string, depth: number) => {
        const entries = Object.entries(bag);

        walked.add(bag);

        for (let index = entries.length - 1; index >= 0; index -= 1) {
            const [key, value] = entries[index];

            stack.push({ path: prefix === '' ? key : `${prefix}.${key}`, value, depth });
        }
    };

    if (isPlainObject(errors)) walk(errors, '', 1);

    while (stack.length > 0) {
        const { path, value, depth } = stack.pop()!;

        if (isPlainObject(value)) {
            // An object met again, as in a cycle, is not walked twice.
            if (depth < MAX_DEPTH && !walked.has(value)) walk(value, path, depth + 1);
            continue;
        }

        const messages = (typeof value === 'string' ? [value] : Array.isArray(value) ? value : []).filter(
            (message): message is string => typeof message === 'string' && message !== '',
        );

        if (messages.length === 0) continue;

        // Only these four, so a resolver that answers a wider object cannot replace the message, id or path.
        const { target, field, line, severity } = resolve(path) ?? {};

        for (const message of messages) {
            // The place among the messages at this path so far, as a flat and a nested path can be the same.
            const place = places.get(path) ?? 0;

            places.set(path, place + 1);
            problems.push({
                // JSON, so that no other path and place can give the same id, as `${path}#${place}` could.
                id: JSON.stringify([path, place]),
                path,
                severity: severityOf({ severity }),
                message,
                ...(target === undefined ? {} : { target }),
                ...(field === undefined ? {} : { field }),
                ...(line === undefined ? {} : { line }),
            });
        }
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
