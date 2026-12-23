import { act, fireEvent, within } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const machineTimeZone = process.env.TZ;

/* Node reads process.env.TZ afresh whenever it is set, and a fresh module keeps no formatter of the zone before. */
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
 | both, or React throws the server's HTML away. No card shows a time, so
 | the server's clock and zone change nothing a card draws; a member's
 | details, which do, open only in the browser.
 */
describe('RunCrew drawn on a server', () => {
    it('hydrates a live crew drawn on a server in another zone, seconds before, and its details tick in the browser', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(T0);
        setMachineTimeZone('Asia/Kolkata');
        vi.resetModules();

        const server = await import('./crew');
        const { crewRun } = await import('./crew-fixtures');
        const run = crewRun(T0);
        const html = renderToString(<server.RunCrew run={run} />);

        vi.setSystemTime(T0 + 3_000);
        setMachineTimeZone('America/New_York');
        vi.resetModules();

        const client = await import('./crew');
        const container = document.createElement('div');
        const recoverable = vi.fn();
        const error = vi.spyOn(console, 'error');
        let root: Root | undefined;

        container.innerHTML = html;
        document.body.append(container);

        await act(async () => {
            root = hydrateRoot(container, <client.RunCrew run={run} />, { onRecoverableError: recoverable });
        });

        try {
            expect(recoverable).not.toHaveBeenCalled();
            expect(error.mock.calls.filter(([message]) => /hydrat|did(?:n't| not) match/i.test(String(message)))).toEqual([]);
            expect(container.querySelectorAll('[role="treeitem"]')).toHaveLength(8);

            act(() => {
                fireEvent.click(container.querySelector('[data-node-id="compare"] [data-part="name"]')!);
            });

            const time = within(document.body.querySelector<HTMLElement>('[role="dialog"]')!).getByText('Time', { selector: 'dt' }).nextElementSibling!;

            // 3m 30s at the server's moment, 3 s on in the browser, written in the browser's zone.
            expect(time).toHaveTextContent('3m 33s so far, since 8:56:30 AM');
        } finally {
            act(() => root?.unmount());
            container.remove();
        }
    });
});
