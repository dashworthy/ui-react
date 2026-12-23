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
 | both, or React throws the server's HTML away. The server's clock and zone
 | are not the viewer's: without the app's `now`, a live run shows no time,
 | and without `timeZone` the times are written in UTC, until the page has
 | hydrated. Then the browser fills both in.
 */
describe('RunInbox drawn on a server', () => {
    it('hydrates live runs drawn on a server in another zone, seconds before', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(T0);
        setMachineTimeZone('Asia/Kolkata');
        vi.resetModules();

        const server = await import('./inbox');
        const { inboxRuns } = await import('./inbox-fixtures');
        const runs = inboxRuns(T0);
        const html = renderToString(<server.RunInbox runs={runs} />);

        vi.setSystemTime(T0 + 3_000);
        setMachineTimeZone('America/New_York');
        vi.resetModules();

        const client = await import('./inbox');
        const container = document.createElement('div');
        const recoverable = vi.fn();
        const error = vi.spyOn(console, 'error');
        let root: Root | undefined;

        container.innerHTML = html;
        document.body.append(container);

        await act(async () => {
            root = hydrateRoot(container, <client.RunInbox runs={runs} />, { onRecoverableError: recoverable });
        });

        try {
            expect(recoverable).not.toHaveBeenCalled();
            expect(error.mock.calls.filter(([message]) => /hydrat|did(?:n't| not) match/i.test(String(message)))).toEqual([]);

            const time = (key: string) => container.querySelector(`[data-run-key="${key}"] [data-part="time"]`);

            expect(time('run-212')).toHaveTextContent('4m 15s');
            expect(time('run-212')).toHaveAttribute('title', 'From 8:55:48 AM, still going');
            expect(time('run-207')).toHaveAttribute('title', 'From 7:00:00 AM to 7:08:05 AM');
        } finally {
            act(() => root?.unmount());
            container.remove();
        }
    });

    it('draws no live time and writes times in UTC on a server, and draws them with the app’s clock', async () => {
        const { RunInbox } = await import('./inbox');
        const { inboxRuns } = await import('./inbox-fixtures');
        const runs = inboxRuns(T0);
        const container = document.createElement('div');
        const time = (key: string) => container.querySelector(`[data-run-key="${key}"] [data-part="time"]`);
        const described = (key: string) => container.querySelector(`[data-run-key="${key}"]`)!.getAttribute('aria-describedby')!;

        container.innerHTML = renderToString(<RunInbox runs={runs} />);

        expect(time('run-212')).toBeNull();
        expect(described('run-212')).not.toMatch(/-time\b/);
        expect(time('run-207')).toHaveAttribute('title', 'From 12:00:00 PM to 12:08:05 PM');

        container.innerHTML = renderToString(<RunInbox runs={runs} now={T0} />);

        expect(time('run-212')).toHaveTextContent('4m 12s');
        expect(described('run-212')).toMatch(/-time\b/);
    });
});
