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

/** The part named `name` of the row of the message `id`, in `container`. */
const part = (container: HTMLElement, id: string, name: string) =>
    container.querySelector<HTMLElement>(`[data-message-id="${id}"] [data-part="${name}"]`);

/*
 | A page drawn on a server and hydrated in a browser must draw the same in
 | both, or React throws the server's HTML away. The server's clock and zone
 | are not the viewer's: without the app's `now`, a live message shows no
 | length, and without `timeZone` the times of day are in UTC, until the
 | page has hydrated. Then the browser fills both in.
 */
describe('SequenceDiagram drawn on a server', () => {
    it('hydrates a live sequence drawn on a server in another zone, seconds before', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(T0);
        setMachineTimeZone('Asia/Kolkata');
        vi.resetModules();

        const server = await import('./sequence-diagram');
        const { releaseSequence } = await import('./sequence-fixtures');
        const sequence = releaseSequence(T0);
        const html = renderToString(<server.SequenceDiagram sequence={sequence} />);

        vi.setSystemTime(T0 + 3_000);
        setMachineTimeZone('America/New_York');
        vi.resetModules();

        const client = await import('./sequence-diagram');
        const container = document.createElement('div');
        const recoverable = vi.fn();
        const error = vi.spyOn(console, 'error');
        let root: Root | undefined;

        container.innerHTML = html;
        document.body.append(container);

        await act(async () => {
            root = hydrateRoot(container, <client.SequenceDiagram sequence={sequence} />, { onRecoverableError: recoverable });
        });

        try {
            expect(recoverable).not.toHaveBeenCalled();
            expect(error.mock.calls.filter(([message]) => /hydrat|did(?:n't| not) match/i.test(String(message)))).toEqual(
                [],
            );
            expect(part(container, 'sign-off-ask', 'elapsed')).toHaveTextContent('55s');
            expect(part(container, 'collect-draft', 'time')).toHaveAttribute('title', '8:48:12 AM');
            expect(container.querySelector('[data-message-id="collect-draft"] > .sr-only')).toHaveTextContent(
                'Collect to Draft, call: next. 8:48:12 AM, at the start.',
            );
        } finally {
            act(() => root?.unmount());
            container.remove();
        }
    });

    it('draws no live length and writes times of day in UTC on a server, and draws the length with the app’s clock', async () => {
        const { SequenceDiagram } = await import('./sequence-diagram');
        const { releaseSequence } = await import('./sequence-fixtures');
        const sequence = releaseSequence(T0);
        const container = document.createElement('div');

        container.innerHTML = renderToString(<SequenceDiagram sequence={sequence} />);

        expect(part(container, 'sign-off-ask', 'elapsed')).toBeNull();
        expect(part(container, 'collect-draft', 'time')).toHaveAttribute('title', '1:48:12 PM');
        expect(container.querySelector('[data-message-id="sign-off-ask"] > .sr-only')).toHaveTextContent(/Needs you\.$/);

        container.innerHTML = renderToString(<SequenceDiagram sequence={sequence} now={T0} />);

        expect(part(container, 'sign-off-ask', 'elapsed')).toHaveTextContent('52s');
    });
});
