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
 | are not the viewer's: without the app's `now`, a live block is a mark at
 | its start with no now line, and without `timeZone` the axis and the
 | times are in UTC, until the page has hydrated. Then the browser fills
 | both in.
 */
describe('RunLanes drawn on a server', () => {
    it('hydrates live lanes drawn on a server in another zone, seconds before', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(T0);
        setMachineTimeZone('Asia/Kolkata');
        vi.resetModules();

        const server = await import('./lanes');
        const { crewLanes } = await import('./lanes-fixtures');
        const lanes = crewLanes(T0);
        const html = renderToString(<server.RunLanes lanes={lanes} />);

        vi.setSystemTime(T0 + 3_000);
        setMachineTimeZone('America/New_York');
        vi.resetModules();

        const client = await import('./lanes');
        const container = document.createElement('div');
        const recoverable = vi.fn();
        const error = vi.spyOn(console, 'error');
        let root: Root | undefined;

        container.innerHTML = html;
        document.body.append(container);

        await act(async () => {
            root = hydrateRoot(container, <client.RunLanes lanes={lanes} />, { onRecoverableError: recoverable });
        });

        try {
            expect(recoverable).not.toHaveBeenCalled();
            expect(error.mock.calls.filter(([message]) => /hydrat|did(?:n't| not) match/i.test(String(message)))).toEqual(
                [],
            );

            const block = (id: string) => container.querySelector(`[data-block-id="${id}"]`);

            expect(block('sign-off')).toHaveTextContent('From 8:58:50 AM, still going, 1m 13s.');
            expect(block('plan')).toHaveTextContent('From 8:48:00 AM to 8:49:30 AM, 1m 30s.');
            expect(container.querySelector('[data-part="now"]')).toBeInTheDocument();
            expect(container.querySelector('[data-part="now-label"]')).toBeInTheDocument();
        } finally {
            act(() => root?.unmount());
            container.remove();
        }
    });

    it('draws a live block as a mark with no now line and writes times in UTC on a server, and draws now with the app’s clock', async () => {
        const { RunLanes } = await import('./lanes');
        const { crewLanes } = await import('./lanes-fixtures');
        const lanes = crewLanes(T0);
        const container = document.createElement('div');

        container.innerHTML = renderToString(<RunLanes lanes={lanes} />);

        const signOff = () => container.querySelector<HTMLElement>('[data-block-id="sign-off"]')!;

        expect(signOff()).toHaveTextContent('Sign-off. Needs you. From 1:58:50 PM, still going.');
        // No length: its width is 0%, by its own style or by its start and end variables.
        const width = signOff().style.width;

        expect(
            /^[\d.]+%$/.test(width)
                ? width
                : signOff().style.getPropertyValue('--block-end') === signOff().style.getPropertyValue('--block-start')
                  ? '0%'
                  : width,
        ).toBe('0%');
        expect(container.querySelector('[data-part="now"]')).toBeNull();
        expect(container.querySelector('[data-block-id="plan"]')).toHaveTextContent('From 1:48:00 PM to 1:49:30 PM, 1m 30s.');

        container.innerHTML = renderToString(<RunLanes lanes={lanes} now={T0} />);

        expect(signOff()).toHaveTextContent('still going, 1m 10s.');
        expect(container.querySelector('[data-part="now"]')).not.toBeNull();
    });
});
