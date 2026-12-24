import { afterEach, describe, expect, it, vi } from 'vitest';

import { cpuMs, leastCpuMs } from './test-timing';

/** Makes process.threadCpuUsage give these readings in microseconds, user and system, one per call. */
function readings(...times: Array<[number, number]>): void {
    const next = [...times];

    vi.spyOn(process, 'threadCpuUsage').mockImplementation(() => {
        const [user, system] = next.shift()!;

        return { user, system };
    });
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe('cpuMs', () => {
    it("counts the thread's user and system time, in milliseconds", () => {
        readings([1_000, 500], [3_000, 1_750]);

        expect(cpuMs(() => undefined)).toBe(3.25);
    });

    it('counts no time that the thread spends waiting', () => {
        const waited = new Int32Array(new SharedArrayBuffer(4));

        expect(cpuMs(() => Atomics.wait(waited, 0, 0, 200))).toBeLessThan(50);
    });

    it.each([
        ['an async function', async () => undefined],
        ['work that gives back a promise', () => Promise.resolve(1)],
        ["work that gives back a thenable, as React's act does", () => ({ then: (done: () => void) => done() })],
    ])('refuses %s, whose work goes on after it returns, so only its start would be timed', (_case, work) => {
        expect(() => cpuMs(work as () => void)).toThrow(TypeError);
        expect(() => leastCpuMs(2, () => undefined, work as () => void)).toThrow(TypeError);
    });

    it('counts the time that the thread spends working', () => {
        const until = (ms: number) => () => {
            // test-timing: allow clock, spins until the thread has used `ms` of CPU time, by the clock cpuMs reads
            const { user, system } = process.threadCpuUsage();
            const started = (user + system) / 1_000;

            for (;;) {
                // test-timing: allow clock, as above
                const now = process.threadCpuUsage();

                if ((now.user + now.system) / 1_000 - started >= ms) {
                    return;
                }
            }
        };

        expect(cpuMs(until(20))).toBeGreaterThanOrEqual(20);
    });
});

describe('leastCpuMs', () => {
    it('runs the pieces of work in turn, round after round', () => {
        const ran: string[] = [];

        leastCpuMs(3, () => ran.push('a'), () => ran.push('b'));

        expect(ran).toEqual(['a', 'b', 'a', 'b', 'a', 'b']);
    });

    it('gives the least time of each piece over the rounds', () => {
        // a takes 5, 2 and 4 ms; b takes 7, 9 and 6.
        readings([0, 0], [5_000, 0], [5_000, 0], [12_000, 0], [12_000, 0], [14_000, 0], [14_000, 0], [23_000, 0], [23_000, 0], [27_000, 0], [27_000, 0], [33_000, 0]);

        expect(leastCpuMs(3, () => undefined, () => undefined)).toEqual([2, 6]);
    });
});
