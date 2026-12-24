/*
 * For tests: how long work takes, timed by the CPU time of the thread that
 * runs it, not by the wall clock. On a busy machine the wall clock also
 * counts the time the thread waits for a core, which the rest of the
 * machine decides: a branch layout that took 150 ms of CPU time took 2.4 s
 * by the wall clock there. CPU time counts only the time the thread ran.
 * One core can still run work more slowly than another, as an efficiency
 * core does, so a bound leaves room for that and a ratio takes the least
 * of a few rounds.
 *
 * It counts this thread only, so work must run here, to its end, before it
 * returns. Work after an await, in a worker or in a child process is not
 * counted, nor is garbage collection on V8's helper threads. So `cpuMs`
 * refuses work that gives back a promise or another thenable, by type and
 * when it runs: write `act(...)`, which gives back a thenable, in braces.
 * Test-only: no entry imports it.
 */

/** The CPU time, in milliseconds, that this thread has used. */
function threadMs(): number {
    const { user, system } = process.threadCpuUsage();

    return (user + system) / 1_000;
}

/** What work gives back, or never for a promise or another thenable, whose work goes on after it returns. */
export type NotThenable<R> = R extends { then: (...args: never[]) => unknown } ? never : R;

/** The CPU time, in milliseconds, that this thread takes to do `work`. */
export function cpuMs<R>(work: () => NotThenable<R>): number {
    const started = threadMs();
    const result: unknown = work();
    const took = threadMs() - started;

    if (typeof (result as { then?: unknown } | null | undefined)?.then === 'function') {
        throw new TypeError('cpuMs times work that runs to its end before it returns, and this work gave back a promise or another thenable.');
    }

    return took;
}

/**
 * The least CPU time, in milliseconds, that each piece of work takes in
 * `rounds` rounds. The pieces take turns in each round, so a slow core, or
 * a cache that other work fills, slows each of them alike.
 */
export function leastCpuMs<R extends unknown[]>(rounds: number, ...works: { [K in keyof R]: () => NotThenable<R[K]> }): number[] {
    const least = works.map(() => Number.POSITIVE_INFINITY);

    for (let round = 0; round < rounds; round += 1) {
        works.forEach((work: () => unknown, i) => {
            least[i] = Math.min(least[i], cpuMs(work));
        });
    }

    return least;
}
