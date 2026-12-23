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
 * A problem's severity as the list shows and counts it: `warning` only when it says so, and
 * `error` for any other level or none (problems that arrive as JSON are not checked by the
 * types), the safe side, as an error stops a save.
 */
export function severityOf(problem: Pick<Problem, 'severity'>): ProblemSeverity {
    return problem.severity === 'warning' ? 'warning' : 'error';
}

/**
 * Turns an error bag, such as Inertia's `errors`, into problems, in the bag's order. `resolve` says
 * where each path is; a path it does not know (it answers `null` or `undefined`) gives a problem
 * about the whole, so no error is dropped. A path with several messages gives a problem for each.
 * Each problem's id is its path and its place among the path's messages, as JSON: `["name",0]`.
 */
export function problemsFromErrors(
    errors: ProblemErrorBag,
    resolve: (path: string) => ProblemLocation | null | undefined,
): Problem[] {
    return Object.entries(errors).flatMap(([path, value]) => {
        const messages = (typeof value === 'string' ? [value] : (value ?? [])).filter((message) => message !== '');
        const { severity, ...location } = resolve(path) ?? {};

        return messages.map((message, index) => ({
            // JSON, so that no other path and place can give the same id, as `${path}#${index}` could.
            id: JSON.stringify([path, index]),
            path,
            severity: severityOf({ severity }),
            message,
            ...location,
        }));
    });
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

    for (const problem of problems) {
        const key = problem.target ? targetKey(problem.target) : 'whole';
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

/** `No problems`, `3 problems`, or `3 problems: 2 errors, 1 warning` when there are both. */
export function problemsSummary({ total, errors, warnings }: ProblemCounts): string {
    if (total === 0) return 'No problems';

    const head = plural(total, 'problem');

    return errors > 0 && warnings > 0 ? `${head}: ${plural(errors, 'error')}, ${plural(warnings, 'warning')}` : head;
}

/**
 * The line markers for the problems that have a line, in their order, each message led by its
 * field: the `{ line, severity, message }` a text view marks its lines with.
 */
export function problemLineMarkers(problems: readonly Problem[]): ProblemLineMarker[] {
    return problems.flatMap((problem) =>
        problem.line === undefined
            ? []
            : [
                  {
                      line: problem.line,
                      severity: severityOf(problem),
                      message: problem.field ? `${problem.field}: ${problem.message}` : problem.message,
                  },
              ],
    );
}
