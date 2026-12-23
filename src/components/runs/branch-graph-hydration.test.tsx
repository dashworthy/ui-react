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
 | are not the viewer's: without the app's `now`, a live step is a mark at
 | its start with no now line, and without `timeZone` the axis and the times
 | are in UTC, until the page has hydrated. Then the browser fills both in.
 */
describe('BranchGraph drawn on a server', () => {
    it('hydrates a live run drawn on a server in another zone, seconds before', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(T0);
        setMachineTimeZone('Asia/Kolkata');
        vi.resetModules();

        const server = await import('./branch-graph');
        const { releaseRun } = await import('./branch-graph-fixtures');
        const run = releaseRun(T0);
        const html = renderToString(<server.BranchGraph run={run} />);

        vi.setSystemTime(T0 + 3_000);
        setMachineTimeZone('America/New_York');
        vi.resetModules();

        const client = await import('./branch-graph');
        const container = document.createElement('div');
        const recoverable = vi.fn();
        const error = vi.spyOn(console, 'error');
        let root: Root | undefined;

        container.innerHTML = html;
        document.body.append(container);

        await act(async () => {
            root = hydrateRoot(container, <client.BranchGraph run={run} />, { onRecoverableError: recoverable });
        });

        try {
            expect(recoverable).not.toHaveBeenCalled();
            expect(error.mock.calls.filter(([message]) => /hydrat|did(?:n't| not) match/i.test(String(message)))).toEqual([]);

            const item = (id: string) => container.querySelector(`[data-item-id="${id}"]`);

            expect(item('unit')).toHaveTextContent('From 8:58:20 AM, still going, 1m 43s.');
            expect(item('plan')).toHaveTextContent('From 8:53:00 AM to 8:54:00 AM, 1m 00s.');
            expect(container.querySelector('[data-part="now"]')).toBeInTheDocument();
            expect(container.querySelector('[data-part="now-label"]')).toBeInTheDocument();
        } finally {
            act(() => root?.unmount());
            container.remove();
        }
    });

    it('draws a live step as a mark with no now line and writes times in UTC on a server, and draws now with the app’s clock', async () => {
        const { BranchGraph } = await import('./branch-graph');
        const { releaseRun } = await import('./branch-graph-fixtures');
        const run = releaseRun(T0);
        const container = document.createElement('div');

        container.innerHTML = renderToString(<BranchGraph run={run} />);

        const unit = () => container.querySelector<HTMLElement>('[data-item-id="unit"]')!;

        expect(unit()).toHaveTextContent('Unit tests. Running. From 1:58:20 PM, still going.');
        expect(unit().style.getPropertyValue('--at-end')).toBe(unit().style.getPropertyValue('--at-start'));
        expect(container.querySelector('[data-part="now"]')).toBeNull();
        expect(container.querySelector('[data-item-id="plan"]')).toHaveTextContent('From 1:53:00 PM to 1:54:00 PM, 1m 00s.');

        container.innerHTML = renderToString(<BranchGraph run={run} now={T0} />);

        expect(unit()).toHaveTextContent('still going, 1m 40s.');
        expect(container.querySelector('[data-part="now"]')).not.toBeNull();
    });
});
