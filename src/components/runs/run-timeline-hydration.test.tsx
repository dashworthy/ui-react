import { act } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const machineTimeZone = process.env.TZ;

/*
 | Node reads process.env.TZ afresh whenever it is set, and a fresh module
 | keeps no formatter of the zone before: so the server and the browser can
 | each be in a zone of their own.
 */
function setMachineTimeZone(zone: string | undefined): void {
    if (zone === undefined) {
        delete process.env.TZ;
    } else {
        process.env.TZ = zone;
    }
}

afterEach(() => {
    setMachineTimeZone(machineTimeZone);
    vi.useRealTimers();
    vi.restoreAllMocks();
});

/*
 | A page drawn on a server and hydrated in a browser must draw the same in
 | both, or React throws the server's HTML away. Without the app's `now`,
 | the server's clock and zone are not the viewer's: until the page has
 | hydrated the timeline writes no "ago" and no running time, and its times
 | of day in the zone given, or UTC. Then the browser fills them in.
 */
describe('RunTimeline drawn on a server', () => {
    it.each(['finishedTimeline', 'releaseTimeline'] as const)(
        'hydrates %s drawn on a server in another zone, five seconds before, without now',
        async (fixture) => {
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(T0);
            setMachineTimeZone('Asia/Kolkata');
            vi.resetModules();

            const server = await import('./run-timeline');
            const fixtures = await import('./run-timeline-fixtures');
            const run = fixtures[fixture](T0);
            const html = renderToString(<server.RunTimeline run={run} />);

            vi.setSystemTime(T0 + 5_000);
            setMachineTimeZone('America/New_York');
            vi.resetModules();

            const client = await import('./run-timeline');
            const container = document.createElement('div');
            const recoverable = vi.fn();
            const error = vi.spyOn(console, 'error');
            let root: Root | undefined;

            container.innerHTML = html;
            document.body.append(container);

            await act(async () => {
                root = hydrateRoot(container, <client.RunTimeline run={run} />, { onRecoverableError: recoverable });
            });

            try {
                expect(recoverable).not.toHaveBeenCalled();
                expect(
                    error.mock.calls.filter(([message]) => /hydrat|did(?:n't| not) match/i.test(String(message))),
                ).toEqual([]);

                const started = container.querySelector('[data-step-id="collect"] [data-part="started"]');

                expect(started).toHaveTextContent(/ago/);
            } finally {
                act(() => root?.unmount());
                container.remove();
            }
        },
    );

    it('writes no ago and no running time on the server without now, and its times of day in UTC', () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(T0);

        return import('./run-timeline-fixtures').then(async ({ releaseTimeline }) => {
            const { RunTimeline } = await import('./run-timeline');
            const container = document.createElement('div');

            container.innerHTML = renderToString(<RunTimeline run={releaseTimeline(T0)} />);

            const started = container.querySelector('[data-step-id="collect"] [data-part="started"]')!;

            expect(started.textContent).not.toMatch(/ago/);
            expect(started).toHaveTextContent('1:47:00 PM');
            expect(container.querySelector('[data-part="duration"][data-live]')).toBeNull();
        });
    });
});
