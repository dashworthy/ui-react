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
 | are not the viewer's: without the app's `now`, a live step shows no time,
 | and without `timeZone` the times are in UTC, until the page has
 | hydrated. Then the browser fills both in.
 */
describe('HandoffRelay drawn on a server', () => {
    it('hydrates a live relay drawn on a server in another zone, seconds before', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(T0);
        setMachineTimeZone('Asia/Kolkata');
        vi.resetModules();

        const server = await import('./handoff-relay');
        const { releaseRelay } = await import('./relay-fixtures');
        const relay = releaseRelay(T0);
        const html = renderToString(<server.HandoffRelay relay={relay} />);

        vi.setSystemTime(T0 + 3_000);
        setMachineTimeZone('America/New_York');
        vi.resetModules();

        const client = await import('./handoff-relay');
        const container = document.createElement('div');
        const recoverable = vi.fn();
        const error = vi.spyOn(console, 'error');
        let root: Root | undefined;

        container.innerHTML = html;
        document.body.append(container);

        await act(async () => {
            root = hydrateRoot(container, <client.HandoffRelay relay={relay} />, { onRecoverableError: recoverable });
        });

        try {
            expect(recoverable).not.toHaveBeenCalled();
            expect(error.mock.calls.filter(([message]) => /hydrat|did(?:n't| not) match/i.test(String(message)))).toEqual(
                [],
            );

            const step = (id: string) => container.querySelector(`[data-step-id="${id}"] [data-part="time"]`);

            expect(step('sign-off')).toHaveTextContent('23s');
            expect(step('collect')).toHaveAttribute('title', 'From 8:47:00 AM to 8:48:12 AM');
            expect(container.querySelector('[data-slot="handoff-card"] [data-part="at"]')).toHaveTextContent('8:48:12 AM');
        } finally {
            act(() => root?.unmount());
            container.remove();
        }
    });

    it('draws no live time and writes times in UTC on a server, and draws the live time with the app’s clock', async () => {
        const { HandoffRelay } = await import('./handoff-relay');
        const { releaseRelay } = await import('./relay-fixtures');
        const relay = releaseRelay(T0);
        const container = document.createElement('div');

        container.innerHTML = renderToString(<HandoffRelay relay={relay} />);

        expect(container.querySelector('[data-step-id="sign-off"] [data-part="time"]')).toBeNull();
        expect(container.querySelector('[data-step-id="collect"] [data-part="time"]')).toHaveAttribute(
            'title',
            'From 1:47:00 PM to 1:48:12 PM',
        );

        container.innerHTML = renderToString(<HandoffRelay relay={relay} now={T0} />);

        expect(container.querySelector('[data-step-id="sign-off"] [data-part="time"]')).toHaveTextContent('20s');
    });
});
