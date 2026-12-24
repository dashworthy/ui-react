/*
 * For tests: how long work takes, timed by the CPU time of the thread that
 * runs it, not by the wall clock. On a busy machine the wall clock also
 * counts the time the thread waits for a core, which the rest of the
 * machine decides: a branch layout that took 150 ms of CPU time took 2.4 s
 * by the wall clock there. CPU time counts only the time the thread ran.
 * One core can still run work more slowly than another, as an efficiency
 * core does, so a bound leaves room for that and a ratio takes the least
 * of a few rounds.
 * Test-only: no entry imports it.
 */

/** The CPU time, in milliseconds, that this thread has used. */
function threadMs(): number {
    const { user, system } = process.threadCpuUsage();

    return (user + system) / 1_000;
}

/** The CPU time, in milliseconds, that this thread takes to do `work`. */
export function cpuMs(work: () => void): number {
    const started = threadMs();

    work();

    return threadMs() - started;
}

/**
 * The least CPU time, in milliseconds, that each piece of work takes in
 * `rounds` rounds. The pieces take turns in each round, so a slow core, or
 * a cache that other work fills, slows each of them alike.
 */
export function leastCpuMs(rounds: number, ...works: Array<() => void>): number[] {
    const least = works.map(() => Number.POSITIVE_INFINITY);

    for (let round = 0; round < rounds; round += 1) {
        works.forEach((work, i) => {
            least[i] = Math.min(least[i], cpuMs(work));
        });
    }

    return least;
}
