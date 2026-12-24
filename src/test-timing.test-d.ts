import { describe, expectTypeOf, it } from 'vitest';

import { cpuMs, leastCpuMs } from './test-timing';

// tsc (npm run typecheck) fails here if cpuMs or leastCpuMs takes work that gives back a promise or
// another thenable: its work goes on after it returns, so they would time only its start.
describe('cpuMs and leastCpuMs, by type', () => {
    it('take work that runs to its end, and give milliseconds', () => {
        expectTypeOf(cpuMs(() => undefined)).toEqualTypeOf<number>();
        expectTypeOf(cpuMs(() => [1, 2].push(3))).toEqualTypeOf<number>();
        expectTypeOf(leastCpuMs(3, () => 'a', () => ({ size: 1 }))).toEqualTypeOf<number[]>();
    });

    it('refuse work that gives back a promise or another thenable', () => {
        // @ts-expect-error — an async function's work goes on after its first await.
        cpuMs(async () => undefined);
        // @ts-expect-error — so does a promise's.
        cpuMs(() => Promise.resolve(1));
        // @ts-expect-error — and a thenable's, such as React's act gives back.
        cpuMs(() => ({ then: (done: () => void) => done() }));
        // @ts-expect-error — leastCpuMs refuses one too, among other work.
        leastCpuMs(3, () => undefined, async () => undefined);
    });
});
