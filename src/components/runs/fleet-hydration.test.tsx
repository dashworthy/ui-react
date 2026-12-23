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

const timeOf = (container: HTMLElement, id: string) =>
    container.querySelector(`[data-slot="run-fleet-card"][data-run-id="${id}"] [data-part="time"]`);

/*
 | A page drawn on a server and hydrated in a browser must draw the same in
 | both, or React throws the server's HTML away. The server's clock and zone
 | are not the viewer's: without the app's `now`, a live run's time is empty
 | and a time's title is in UTC until the page has hydrated. Then the
 | browser fills them in, and the open tree with them.
 */
describe('RunFleet drawn on a server', () => {
    it('hydrates live runs with a tree open, drawn on a server in another zone, seconds before', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(T0);
        setMachineTimeZone('Asia/Kolkata');
        vi.resetModules();

        const server = await import('./fleet');
        const { projectRuns } = await import('./fleet-fixtures');
        const runs = projectRuns(T0);
        const html = renderToString(<server.RunFleet runs={runs} defaultOpenId="release-notes" />);

        vi.setSystemTime(T0 + 3_000);
        setMachineTimeZone('America/New_York');
        vi.resetModules();

        const client = await import('./fleet');
        const container = document.createElement('div');
        const recoverable = vi.fn();
        const error = vi.spyOn(console, 'error');
        let root: Root | undefined;

        container.innerHTML = html;
        document.body.append(container);

        await act(async () => {
            root = hydrateRoot(container, <client.RunFleet runs={runs} defaultOpenId="release-notes" />, { onRecoverableError: recoverable });
        });

        try {
            expect(recoverable).not.toHaveBeenCalled();
            expect(error.mock.calls.filter(([message]) => /hydrat|did(?:n't| not) match/i.test(String(message)))).toEqual([]);
            expect(timeOf(container, 'release-notes')).toHaveTextContent('13m 03s');
            expect(timeOf(container, 'release-notes')).toHaveAttribute('title', 'From 8:47:00 AM, still going');
            expect(timeOf(container, 'docs-rebuild')).toHaveAttribute('title', 'From 8:51:00 AM to 8:56:00 AM');
            expect(container.querySelector('[data-slot="run-fleet-tree"] [role="tree"]')).toBeInTheDocument();
        } finally {
            act(() => root?.unmount());
            container.remove();
        }
    });

    it('draws no running time and writes titles in UTC on a server, and draws them with the app’s clock and zone', async () => {
        const { RunFleet } = await import('./fleet');
        const { projectRuns } = await import('./fleet-fixtures');
        const runs = projectRuns(T0);
        const container = document.createElement('div');

        container.innerHTML = renderToString(<RunFleet runs={runs} />);

        expect(timeOf(container, 'release-notes')).toHaveTextContent('');
        expect(timeOf(container, 'release-notes')).not.toHaveAttribute('title');
        expect(timeOf(container, 'docs-rebuild')).toHaveTextContent('5m 00s');
        expect(timeOf(container, 'docs-rebuild')).toHaveAttribute('title', 'From 1:51:00 PM to 1:56:00 PM');

        container.innerHTML = renderToString(<RunFleet runs={runs} now={T0} timeZone="Asia/Tokyo" />);

        expect(timeOf(container, 'release-notes')).toHaveTextContent('13m 00s');
        expect(timeOf(container, 'release-notes')).toHaveAttribute('title', 'From 10:47:00 PM, still going');
    });
});
