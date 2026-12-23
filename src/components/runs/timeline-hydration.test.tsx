import { act } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TimelineRow } from '../../lib/runs/types';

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

/** Draws `rows` on a "server" in `serverZone`, then hydrates them in a "browser" in `browserZone`, `later` ms on. */
async function hydrate(
    rows: (now: number) => TimelineRow[],
    props: { now?: number; timeZone?: string },
    serverZone: string,
    browserZone: string,
    later = 0,
) {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    setMachineTimeZone(serverZone);
    vi.resetModules();

    const server = await import('./timeline');
    const html = renderToString(<server.Timeline rows={rows(T0)} {...props} />);

    vi.setSystemTime(T0 + later);
    setMachineTimeZone(browserZone);
    vi.resetModules();

    const client = await import('./timeline');
    const container = document.createElement('div');
    const recoverable = vi.fn();
    const error = vi.spyOn(console, 'error');
    let root: Root | undefined;

    container.innerHTML = html;
    document.body.append(container);

    await act(async () => {
        root = hydrateRoot(container, <client.Timeline rows={rows(T0)} {...props} />, { onRecoverableError: recoverable });
    });

    return {
        container,
        recoverable,
        hydrationErrors: () =>
            error.mock.calls.filter(([message]) => /hydrat|did(?:n't| not) match/i.test(String(message))),
        unmount: () => {
            act(() => root?.unmount());
            container.remove();
        },
    };
}

/*
 | A page drawn on a server and hydrated in a browser must draw the same in
 | both, or React throws the server's HTML away. The server's zone and clock
 | are not the viewer's: with no timeZone the axis and the times are in UTC,
 | and with no now a live bar has no running length, until the page has
 | hydrated. Then the browser draws them in the viewer's zone, on the
 | viewer's clock.
 */
describe('Timeline drawn on a server', () => {
    it('hydrates a finished run drawn on a server in another zone, with no timeZone', async () => {
        const { finishedTimeline } = await import('./timeline-fixtures');
        const page = await hydrate(finishedTimeline, { now: T0 }, 'UTC', 'America/New_York');

        try {
            expect(page.recoverable).not.toHaveBeenCalled();
            expect(page.hydrationErrors()).toEqual([]);

            const majors = [...page.container.querySelectorAll('[data-part="major"]')].map((cell) => cell.textContent);

            expect(majors.some((label) => /\b(?:8|9) AM\b/.test(label ?? ''))).toBe(true);
        } finally {
            page.unmount();
        }
    });

    it('hydrates a live run drawn on a server seconds before, with no now', async () => {
        const { releaseTimeline } = await import('./timeline-fixtures');
        const page = await hydrate(releaseTimeline, { timeZone: 'UTC' }, 'Asia/Kolkata', 'America/New_York', 3_000);

        try {
            expect(page.recoverable).not.toHaveBeenCalled();
            expect(page.hydrationErrors()).toEqual([]);
            expect(page.container.querySelector('[data-bar-id="sign-off/1"]')!.getAttribute('aria-label')).toMatch(
                /still going, 23s$/,
            );
        } finally {
            page.unmount();
        }
    });
});
