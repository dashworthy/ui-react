import { act } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

/** The name, time and share of each legend row in `container`. */
const rows = (container: HTMLElement) =>
    [...container.querySelectorAll('li')].map((row) => [
        row.querySelector('[data-part="name"]')!.textContent,
        row.querySelector('[data-part="time"]')!.textContent,
    ]);

/*
 | A page drawn on a server and hydrated in a browser must draw the same in
 | both, or React throws the server's HTML away. The server's clock is not
 | the viewer's: without the app's `now`, a growing part shows the time
 | counted so far until the page has hydrated. Then it grows on the
 | viewer's clock.
 */
describe('TimeSplit drawn on a server', () => {
    it('hydrates a live split drawn on a server seconds before', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(T0);
        vi.resetModules();

        const server = await import('./time-split');
        const { liveSplit } = await import('./time-split-fixtures');
        const slices = liveSplit(T0);
        const html = renderToString(<server.TimeSplit slices={slices} />);

        vi.setSystemTime(T0 + 3_000);
        vi.resetModules();

        const client = await import('./time-split');
        const container = document.createElement('div');
        const recoverable = vi.fn();
        const error = vi.spyOn(console, 'error');
        let root: Root | undefined;

        container.innerHTML = html;
        document.body.append(container);

        expect(rows(container)[0]).toEqual(['Needs you', '50s']);
        expect(container.querySelector('[data-part="total"]')).toHaveTextContent('11m 00s');

        await act(async () => {
            root = hydrateRoot(container, <client.TimeSplit slices={slices} />, { onRecoverableError: recoverable });
        });

        try {
            expect(recoverable).not.toHaveBeenCalled();
            expect(error.mock.calls.filter(([message]) => /hydrat|did(?:n't| not) match/i.test(String(message)))).toEqual(
                [],
            );
            expect(rows(container)[0]).toEqual(['Needs you', '2m 53s']);
            expect(container.querySelector('[data-part="total"]')).toHaveTextContent('13m 03s');
        } finally {
            act(() => root?.unmount());
            container.remove();
        }
    });

    it('grows a part to the app’s clock on a server when the app passes one', async () => {
        const { TimeSplit } = await import('./time-split');
        const { liveSplit } = await import('./time-split-fixtures');
        const container = document.createElement('div');

        container.innerHTML = renderToString(<TimeSplit slices={liveSplit(T0)} now={T0} />);

        expect(rows(container)[0]).toEqual(['Needs you', '2m 50s']);
        expect(container.querySelector('[data-part="total"]')).toHaveTextContent('13m 00s');
    });
});
