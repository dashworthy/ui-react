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
 | are not the viewer's: without the app's `now`, a live card draws no
 | running time, and a time's title is in the zone given or UTC, until the
 | page has hydrated. Then the browser fills both in.
 */
describe('RunTree drawn on a server', () => {
    it('hydrates a live run drawn on a server in another zone, seconds before', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(T0);
        setMachineTimeZone('Asia/Kolkata');
        vi.resetModules();

        const server = await import('./run-tree');
        const { releaseRun } = await import('./run-fixtures');
        const run = releaseRun(T0);
        const html = renderToString(<server.RunTree run={run} />);

        vi.setSystemTime(T0 + 3_000);
        setMachineTimeZone('America/New_York');
        vi.resetModules();

        const client = await import('./run-tree');
        const container = document.createElement('div');
        const recoverable = vi.fn();
        const error = vi.spyOn(console, 'error');
        let root: Root | undefined;

        container.innerHTML = html;
        document.body.append(container);

        await act(async () => {
            root = hydrateRoot(container, <client.RunTree run={run} />, { onRecoverableError: recoverable });
        });

        try {
            expect(recoverable).not.toHaveBeenCalled();
            expect(error.mock.calls.filter(([message]) => /hydrat|did(?:n't| not) match/i.test(String(message)))).toEqual(
                [],
            );

            const time = (id: string) =>
                container.querySelector(`[data-node-id="${id}"] > [data-slot="run-tree-card"] [data-part="time"]`);

            expect(time('run')).toHaveTextContent('13m 03s');
            expect(time('collect')).toHaveAttribute('title', 'From 8:47:00 AM to 8:48:12 AM');
        } finally {
            act(() => root?.unmount());
            container.remove();
        }
    });
});
