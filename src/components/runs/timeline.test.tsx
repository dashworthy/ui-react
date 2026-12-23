import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunPart, TimelineRow } from '../../lib/runs/types';
import { ROW_PANEL_PX, Timeline, TRACK_FALLBACK_PX } from './timeline';
import {
    checksTimeline,
    fanOutTimeline,
    finishedTimeline,
    nightlyTimeline,
    notStartedTimeline,
    releaseDaysTimeline,
    releaseTimeline,
} from './timeline-fixtures';

/** 14:00 UTC on Tuesday, December 22nd 2026. */
const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

/*
 | releaseTimeline(T0) runs from 13:47:00 to now, 14:00:00, as its sign-off
 | still waits: 780 seconds. A live window is ten seconds grown by a tenth
 | at a time, to the first length that leaves 2% of it ahead of now (801.8
 | seconds), with 2% of room either side, over the 720px a track takes
 | where nothing can be measured.
 */
const RELEASE = (() => {
    const first = T0 - 780_000;
    let length = 10_000;

    while (length * 0.98 < 780_000) {
        length *= 1.1;
    }

    const [start, end] = [first - length * 0.02, first + length + length * 0.02];

    return { start, length: end - start };
})();
const px = (ms: number, window = RELEASE) => (ms * TRACK_FALLBACK_PX) / window.length;
const x = (moment: number, window = RELEASE) => px(moment - window.start, window);

const row = (name: string) => screen.getByRole('row', { name });
const rowNames = () => screen.getAllByRole('row').map((element) => element.getAttribute('aria-label'));

/** The bar whose accessible name starts with `name`. */
const bar = (name: string) => screen.getByRole('gridcell', { name: new RegExp(`^${name.replace(/[()]/g, '\\$&')}`) });
/** The text of each header part named `part`: `tick` for the bottom row, `major` for the top. */
const labels = (part: string) =>
    [...document.querySelectorAll<HTMLElement>(`[data-part="${part}"]`)].map((element) => element.textContent);
// jsdom 29 and later rounds a length it serialises to four decimals, as a browser does, so a position read back
// from `style` is within 0.0001 of the one drawn; the comparisons below allow 0.0005, not 0.0000005.
const style = (element: HTMLElement, property: 'left' | 'width' | 'top' | 'height') =>
    parseFloat(element.style[property]);

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('Timeline rows', () => {
    it('draws a row per stage, in order, with the rows nested under it after it', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(screen.getByRole('treegrid', { name: 'Timeline' })).toBeInTheDocument();
        expect(rowNames()).toEqual([
            'Collect',
            'Draft',
            'Outline',
            'Write',
            'Edit',
            'Verify',
            'Spelling',
            'Links',
            'Style',
            'Sign-off',
        ]);
        expect(row('Draft')).toHaveAttribute('aria-level', '1');
        expect(row('Outline')).toHaveAttribute('aria-level', '2');
    });

    it('numbers each row among its siblings, and marks the rows that hold others', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(row('Edit')).toHaveAttribute('aria-posinset', '3');
        expect(row('Edit')).toHaveAttribute('aria-setsize', '5');
        expect(row('Links')).toHaveAttribute('aria-posinset', '2');
        expect(row('Links')).toHaveAttribute('aria-setsize', '3');
        expect(row('Verify')).toHaveAttribute('aria-expanded', 'true');
        expect(row('Edit')).not.toHaveAttribute('aria-expanded');
    });

    it('names the grid by the label given', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} label="Run 81 over time" />);

        expect(screen.getByRole('treegrid', { name: 'Run 81 over time' })).toBeInTheDocument();
    });

    it('indents a row’s name by its level', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        const header = (name: string) => within(row(name)).getByRole('rowheader');

        expect(header('Draft').style.paddingLeft).toBe('8px');
        expect(header('Outline').style.paddingLeft).toBe('24px');
        expect(header('Draft').style.width).toBe(`${ROW_PANEL_PX}px`);
    });

    it('says when there is nothing to show', () => {
        const { rerender } = render(<Timeline rows={[]} now={T0} />);

        expect(screen.getByText('Nothing to show yet.')).toBeInTheDocument();
        expect(screen.queryByRole('treegrid')).not.toBeInTheDocument();

        rerender(<Timeline rows={notStartedTimeline()} now={T0} />);

        expect(screen.getByText('Nothing to show yet.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Zoom in' })).not.toBeInTheDocument();
    });
});

describe('Timeline bars', () => {
    it('draws a bar from its start to its end on the axis', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        const collect = bar('Collect');

        expect(style(collect, 'left')).toBeCloseTo(x(T0 - 780_000), 3);
        expect(style(collect, 'width')).toBeCloseTo(px(72_000), 3);
        expect(collect).toHaveAttribute('data-status', 'done');
    });

    it('draws a stage’s visits as bars on its one row', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        const visits = within(row('Edit')).getAllByRole('gridcell');

        expect(visits.map((visit) => visit.dataset.barId)).toEqual(['edit/1', 'edit/2']);
        expect(visits.map((visit) => style(visit, 'top'))).toEqual([5, 5]);
    });

    /* A branch's visit, and the command run inside it, overlap: one sits above the other. */
    it('stacks bars that overlap on one row into lanes, the row growing to hold them', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        const links = within(row('Links'));
        const track = row('Links').querySelector<HTMLElement>('[data-part="track"]')!;

        expect(style(links.getByRole('gridcell', { name: /^Links \(branch\), visit 1/ }), 'top')).toBe(5);
        expect(style(links.getAllByRole('gridcell', { name: /^check-links/ })[0], 'top')).toBe(33);
        expect(style(track, 'height')).toBe(60);
        expect(style(row('Collect').querySelector<HTMLElement>('[data-part="track"]')!, 'height')).toBe(32);
    });

    it('names each bar by its name, kind, visit, status, times and how long it took', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(bar('Edit (stage), visit 2')).toHaveAccessibleName(
            'Edit (stage), visit 2, Done, from 1:57:10 PM to 1:58:40 PM, 1m 30s',
        );
        expect(bar('check-links (command), Failed')).toHaveAccessibleName(
            'check-links (command), Failed, from 1:55:41 PM to 1:57:03 PM, 1m 22s',
        );
    });

    it('names a second attempt, and not a first', () => {
        const rows: TimelineRow[] = [
            {
                id: 'a',
                name: 'A',
                bars: [
                    { id: 'a/1', name: 'Deploy', status: 'failed', attempt: 1, start: at(0), end: at(10) },
                    { id: 'a/2', name: 'Deploy', status: 'done', attempt: 2, start: at(10), end: at(20) },
                ],
            },
        ];

        render(<Timeline rows={rows} now={T0} timeZone="UTC" />);

        expect(
            within(row('A'))
                .getAllByRole('gridcell')
                .map((cell) => cell.getAttribute('aria-label')),
        ).toEqual([
            'Deploy, Failed, from 2:00:00 PM to 2:00:10 PM, 10s',
            'Deploy, attempt 2, Done, from 2:00:10 PM to 2:00:20 PM, 10s',
        ]);
    });

    it('gives the moments in the zone given', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="America/New_York" />);

        expect(bar('Collect')).toHaveAccessibleName('Collect (stage), Done, from 8:47:00 AM to 8:48:12 AM, 1m 12s');
    });

    it('says why a bar failed or what it asks, for a screen reader as for the tooltip', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(bar('check-links (command), Failed')).toHaveAccessibleDescription(
            'Exit code 1. These links answered 404: /docs/api/export, /docs/api/import, /blog/4-1.',
        );
        expect(bar('Collect')).not.toHaveAttribute('aria-describedby');
    });

    it('dates the moments when the run spans more than a day', () => {
        render(<Timeline rows={releaseDaysTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(bar('Build')).toHaveAccessibleName(
            'Build, Done, from Dec 19, 4:00:00 PM to Dec 19, 6:00:00 PM, 2h 00m',
        );
    });

    it('draws a live bar to now, saying it is still going', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        const signOff = bar('Sign-off');

        expect(signOff).toHaveAccessibleName('Sign-off (stage), Needs you, from 1:59:40 PM, still going, 20s');
        expect(signOff).toHaveAttribute('data-live', 'true');
        expect(style(signOff, 'left') + style(signOff, 'width')).toBeCloseTo(x(T0), 3);
    });

    it('grows a live bar into now as the clock ticks, and keeps it there', () => {
        vi.useFakeTimers({ now: T0 });
        render(<Timeline rows={releaseTimeline(T0)} timeZone="UTC" />);

        expect(bar('Sign-off')).toHaveAccessibleName(/still going, 20s$/);

        act(() => {
            vi.advanceTimersByTime(5_000);
        });

        const signOff = bar('Sign-off');
        const nowLine = document.querySelector<HTMLElement>('[data-part="now-line"]')!;

        expect(signOff).toHaveAccessibleName(/still going, 25s$/);
        expect(style(signOff, 'left') + style(signOff, 'width')).toBeCloseTo(style(nowLine, 'left') - ROW_PANEL_PX, 3);
    });

    it('shows the now line only while a bar is live', () => {
        const { rerender } = render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        expect(style(document.querySelector<HTMLElement>('[data-part="now-line"]')!, 'left')).toBeCloseTo(
            ROW_PANEL_PX + x(T0),
            3,
        );

        rerender(<Timeline rows={finishedTimeline(T0)} now={T0} />);

        expect(document.querySelector('[data-part="now-line"]')).not.toBeInTheDocument();
    });

    it('draws a bar that ended without an end time as a mark at its start', () => {
        const rows: TimelineRow[] = [
            { id: 'a', name: 'A', bars: [{ id: 'a/1', name: 'A', status: 'done', start: at(0), end: at(60) }] },
            { id: 'b', name: 'B', bars: [{ id: 'b/1', name: 'B', status: 'failed', start: at(30) }] },
        ];

        render(<Timeline rows={rows} now={T0 + 120_000} timeZone="UTC" />);

        const failed = bar('B');

        expect(failed).toHaveAccessibleName('B, Failed, from 2:00:30 PM, end not known');
        expect(style(failed, 'width')).toBe(4);
        expect(failed).not.toHaveAttribute('data-live');
    });

    it('leaves out a bar not started or with no start', () => {
        const rows: TimelineRow[] = [
            {
                id: 'a',
                name: 'A',
                bars: [
                    { id: 'a/1', name: 'First', status: 'done', start: at(0), end: at(60) },
                    { id: 'a/2', name: 'Queued', status: 'not-started', start: at(61) },
                    { id: 'a/3', name: 'Unknown', status: 'done' },
                ],
            },
        ];

        render(<Timeline rows={rows} now={T0} timeZone="UTC" />);

        expect(within(row('A')).getAllByRole('gridcell').map((cell) => cell.dataset.barId)).toEqual(['a/1']);
    });

    it('marks each bar’s status with an icon as well as a colour', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        for (const cell of screen.getAllByRole('gridcell')) {
            expect(cell.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument();
        }

        expect(bar('check-links (command), Failed').className).toMatch(/\bbg-destructive\b/);
        expect(bar('Sign-off').className).toMatch(/\bbg-warning\b/);
        expect(bar('Style (branch), visit 1').className).toMatch(/\bborder-dashed\b/);
    });

    /*
     | Dark mode comes from theme.css's tokens: nothing names a colour of
     | Tailwind's own palette, which would not follow the theme.
     */
    it('draws only with the theme’s tokens', () => {
        const { container } = render(<Timeline rows={fanOutTimeline(T0)} now={T0} />);
        const palette =
            /\b(?:bg|text|border|ring|from|to|via|fill|stroke)-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d/;

        expect(container.innerHTML).not.toMatch(palette);
    });
});

describe('Timeline tooltip', () => {
    it('opens a bar’s times in a tooltip when the bar has focus', async () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        act(() => bar('check-links (command), Failed').focus());

        const tooltip = await screen.findByRole('tooltip');

        expect(tooltip).toHaveTextContent('check-links');
        expect(tooltip).toHaveTextContent('From 1:55:41 PM to 1:57:03 PM');
        expect(tooltip).toHaveTextContent('1m 22s');
        expect(tooltip).toHaveTextContent('These links answered 404');
    });

    it('says in its tooltip that a live bar is still going', async () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        act(() => bar('Sign-off').focus());

        expect(await screen.findByRole('tooltip')).toHaveTextContent('From 1:59:40 PM, still going');
    });
});

describe('Timeline axis', () => {
    /*
     | The 13 minutes fit 720px at 53px a minute, too close for a label a
     | minute, so it ticks every 2 minutes, grouped by the hour above.
     */
    it('fits the run, ticking at a step its labels have room for, grouped above by the next unit', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(labels('tick')).toEqual(['1:48', '1:50', '1:52', '1:54', '1:56', '1:58', '2:00']);
        expect(labels('major')).toEqual(['Dec 22, 1 PM', 'Dec 22, 2 PM']);
        expect(style(document.querySelector<HTMLElement>('[data-part="tick"]')!, 'left')).toBeCloseTo(
            x(T0 - 720_000),
            3,
        );
    });

    it('labels the axis in the zone given', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="America/New_York" />);

        expect(labels('major')).toEqual(['Dec 22, 8 AM', 'Dec 22, 9 AM']);
    });

    it('ticks by the second for a run of seconds', () => {
        render(<Timeline rows={checksTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(labels('tick')).toEqual([':20', ':25', ':30', ':35', ':40', ':45', ':50', ':55', ':00']);
        expect(labels('major')).toEqual(['1:59 PM', '2:00 PM']);
    });

    it('ticks by the hour, grouped by the day, for a run of days', () => {
        render(<Timeline rows={releaseDaysTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(labels('major')).toEqual(['Sat, Dec 19', 'Sun, Dec 20', 'Mon, Dec 21', 'Tue, Dec 22']);
        expect(labels('tick')[0]).toBe('12 AM');
    });

    it('draws a grid line at each tick', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(document.querySelectorAll('[data-part="gridline"]')).toHaveLength(7);
    });

    it('keeps the header out of the accessibility tree, as each bar names its own times', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        expect(document.querySelector('[data-slot="timeline-header"]')).toHaveAttribute('aria-hidden', 'true');
    });

    /*
     | Zoomed in, a bar or an hour that started before the view's left edge
     | slides under the row panel. An hour's label sticks just right of the
     | panel while any of the hour shows. A bar's label is moved to the
     | panel's edge as the grid scrolls, for the bars that run on past it
     | only, so a tick of the clock lays out no sticky label per bar.
     */
    it('keeps the labels of a bar or a header cell that starts under the row panel in view', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        const labelOf = (element: Element) => element.querySelector<HTMLElement>(':scope > [data-part="label"]')!;
        const major = document.querySelector('[data-part="major"]')!;
        const scroller = document.querySelector<HTMLElement>('[data-slot="timeline-scroller"]')!;
        const moved = (element: Element) => labelOf(element).style.transform;

        expect(major).toHaveClass('overflow-clip');
        expect(labelOf(major)).toHaveClass('sticky');
        expect(labelOf(major).style.left).toBe(`${ROW_PANEL_PX + 6}px`);

        fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
        fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));

        const draft = bar('Draft');

        expect(draft).toHaveClass('overflow-clip');
        expect(labelOf(draft)).not.toHaveClass('sticky');

        scroller.scrollLeft = style(draft, 'left') + 50;
        fireEvent.scroll(scroller);

        expect(parseFloat(/translateX\(([-\d.e]+)px\)/.exec(moved(draft))![1])).toBeCloseTo(50, 3);
        expect(moved(bar('Collect'))).toBe('');

        scroller.scrollLeft = 0;
        fireEvent.scroll(scroller);

        expect(moved(draft)).toBe('');
    });

    it('marks now in the header’s top row, clear of the tick labels', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        const marker = document.querySelector<HTMLElement>('[data-part="now-marker"]')!;

        expect(style(marker, 'left')).toBeCloseTo(x(T0), 3);
        expect(style(marker, 'top')).toBe(4);
    });
});

describe('Timeline zoom', () => {
    const contentWidth = () =>
        style(document.querySelector<HTMLElement>('[data-slot="timeline-content"]')!, 'width') - ROW_PANEL_PX;

    it('zooms in and out by twice at a time, and fits the run again', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        const zoomIn = screen.getByRole('button', { name: 'Zoom in' });
        const zoomOut = screen.getByRole('button', { name: 'Zoom out' });
        const fit = screen.getByRole('button', { name: 'Fit the whole run' });

        expect(contentWidth()).toBe(TRACK_FALLBACK_PX);
        expect(zoomOut).toBeDisabled();
        expect(fit).toBeDisabled();

        fireEvent.click(zoomIn);
        fireEvent.click(zoomIn);

        expect(contentWidth()).toBe(4 * TRACK_FALLBACK_PX);
        expect(style(bar('Collect'), 'width')).toBeCloseTo(4 * px(72_000), 3);
        expect(labels('tick').slice(0, 2)).toEqual([':00', ':30']);

        fireEvent.click(zoomOut);

        expect(contentWidth()).toBe(2 * TRACK_FALLBACK_PX);

        fireEvent.click(fit);

        expect(contentWidth()).toBe(TRACK_FALLBACK_PX);
        expect(zoomOut).toBeDisabled();
    });

    it('stops zooming in at about 400px a second', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        const zoomIn = screen.getByRole('button', { name: 'Zoom in' });

        for (let count = 0; count < 8; count += 1) {
            fireEvent.click(zoomIn);
        }

        expect(zoomIn).toBeDisabled();
        expect(contentWidth()).toBe(256 * TRACK_FALLBACK_PX);
    });

    /*
     | A run of days zoomed in is far wider than the view. However wide, the
     | axis is no more than a million pixels, and only the ticks near the
     | part in view are drawn, so the far end has its ticks as the start does.
     */
    it('stops zooming in before the axis is a million pixels wide', () => {
        render(<Timeline rows={releaseDaysTimeline(T0)} now={T0} />);

        const zoomIn = screen.getByRole('button', { name: 'Zoom in' });

        for (let count = 0; count < 10; count += 1) {
            fireEvent.click(zoomIn);
        }

        expect(zoomIn).toBeDisabled();
        expect(contentWidth()).toBe(1_024 * TRACK_FALLBACK_PX);
    });

    it('draws only the ticks and grid lines near the part of the axis in view', () => {
        render(<Timeline rows={releaseDaysTimeline(T0)} now={T0} timeZone="UTC" />);

        const zoomIn = screen.getByRole('button', { name: 'Zoom in' });

        for (let count = 0; count < 10; count += 1) {
            fireEvent.click(zoomIn);
        }

        const scroller = document.querySelector<HTMLElement>('[data-slot="timeline-scroller"]')!;
        const ticks = () => [...document.querySelectorAll<HTMLElement>('[data-part="tick"]')].map((tick) => style(tick, 'left'));

        scroller.scrollLeft = contentWidth() - TRACK_FALLBACK_PX;
        fireEvent.scroll(scroller);

        expect(ticks().length).toBeLessThan(100);
        expect(Math.max(...ticks())).toBeGreaterThan(contentWidth() - 200);
        expect(document.querySelectorAll('[data-part="gridline"]')).toHaveLength(ticks().length);

        scroller.scrollLeft = 0;
        fireEvent.scroll(scroller);

        expect(Math.min(...ticks())).toBeLessThan(200);
    });

    it('keeps the moment at the middle of the view in the middle as it zooms, and fits from the start', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        const scroller = document.querySelector<HTMLElement>('[data-slot="timeline-scroller"]')!;

        fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
        scroller.scrollLeft = 200;
        fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));

        // The middle was 200 + 360 = 560px in at 1440px wide; at 2880px it is 1120px in.
        expect(scroller.scrollLeft).toBeCloseTo(1_120 - TRACK_FALLBACK_PX / 2, 3);

        fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));

        expect(scroller.scrollLeft).toBeCloseTo(200, 3);

        fireEvent.click(screen.getByRole('button', { name: 'Fit the whole run' }));

        expect(scroller.scrollLeft).toBe(0);
    });

    it('fits the run to the width the grid has beside its row panel', () => {
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(ROW_PANEL_PX + 1_000);

        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        expect(contentWidth()).toBe(1_000);
        expect(style(bar('Collect'), 'width')).toBeCloseTo((72_000 * 1_000) / RELEASE.length, 3);
    });

    it('measures again when the grid’s box changes size', () => {
        let resize: () => void = () => {};
        let width = ROW_PANEL_PX + 1_000;

        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
        vi.stubGlobal(
            'ResizeObserver',
            class {
                constructor(callback: () => void) {
                    resize = callback;
                }

                observe(): void {}

                disconnect(): void {}
            },
        );

        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        width = ROW_PANEL_PX + 500;
        act(() => resize());

        expect(contentWidth()).toBe(500);

        vi.unstubAllGlobals();
    });

    it('still draws the ticks in view after the grid’s box grows while zoomed in', () => {
        let resize: () => void = () => {};
        let width = ROW_PANEL_PX + 400;

        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
        vi.stubGlobal(
            'ResizeObserver',
            class {
                constructor(callback: () => void) {
                    resize = callback;
                }

                observe(): void {}

                disconnect(): void {}
            },
        );

        render(<Timeline rows={releaseDaysTimeline(T0)} now={T0} timeZone="UTC" />);

        for (let count = 0; count < 10; count += 1) {
            fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
        }

        const scroller = document.querySelector<HTMLElement>('[data-slot="timeline-scroller"]')!;

        scroller.scrollLeft = 200_000;
        fireEvent.scroll(scroller);

        width = ROW_PANEL_PX + 1_000;
        act(() => resize());

        const inView = [...document.querySelectorAll<HTMLElement>('[data-part="tick"]')]
            .map((tick) => style(tick, 'left'))
            .filter((left) => left >= 200_000 && left <= 201_000);

        expect(inView.length).toBeGreaterThan(0);

        vi.unstubAllGlobals();
    });
});

describe('Timeline collapsing', () => {
    it('collapses and expands a row from its button, which counts what it holds', async () => {
        const user = userEvent.setup();

        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        await user.click(screen.getByRole('button', { name: 'Collapse Draft' }));

        expect(rowNames()).not.toContain('Outline');
        expect(row('Draft')).toHaveAttribute('aria-expanded', 'false');

        await user.click(screen.getByRole('button', { name: 'Expand Draft, 2 rows inside' }));

        expect(rowNames()).toContain('Outline');
        expect(row('Draft')).toHaveAttribute('aria-expanded', 'true');
    });

    it('starts with the rows named collapsed, the most urgent status inside on the button', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} defaultCollapsed={['verify']} />);

        expect(rowNames()).not.toContain('Links');

        const expand = screen.getByRole('button', { name: 'Expand Verify, 3 rows inside, most urgent: Failed' });

        expect(expand).toHaveAttribute('data-status', 'failed');
    });

    it('keeps the bars of collapsed rows in the window, so collapsing does not rescale', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} defaultCollapsed={['draft', 'verify']} />);

        expect(style(bar('Collect'), 'width')).toBeCloseTo(px(72_000), 3);
    });

    it('does not take a row’s button as a tab stop', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        expect(screen.getByRole('button', { name: 'Collapse Draft' })).toHaveAttribute('tabindex', '-1');
    });
});

describe('Timeline selection', () => {
    it('selects a bar by a click, and marks it', async () => {
        const user = userEvent.setup();
        const onSelect = vi.fn();
        const rows = releaseTimeline(T0);

        render(<Timeline rows={rows} now={T0} onSelect={onSelect} />);

        await user.click(bar('Edit (stage), visit 2'));

        const edit = rows.find((candidate) => candidate.id === 'edit')!;

        expect(onSelect).toHaveBeenCalledWith(edit.bars[1], edit);
        expect(bar('Edit (stage), visit 2')).toHaveAttribute('aria-selected', 'true');
        expect(bar('Edit (stage), visit 1')).toHaveAttribute('aria-selected', 'false');
    });

    it('selects the bar with focus on Enter or Space', async () => {
        const user = userEvent.setup();
        const onSelect = vi.fn();

        render(<Timeline rows={releaseTimeline(T0)} now={T0} onSelect={onSelect} />);

        act(() => bar('Collect').focus());
        await user.keyboard('{Enter}');
        act(() => bar('Outline').focus());
        await user.keyboard(' ');

        expect(onSelect.mock.calls.map((call) => (call[0] as RunPart).id)).toEqual(['collect/1', 'outline/1']);
    });

    it('marks the bar the app names, with or without onSelect', () => {
        const { rerender } = render(<Timeline rows={releaseTimeline(T0)} now={T0} selectedId="write/1" />);

        expect(bar('Write')).toHaveAttribute('aria-selected', 'true');

        rerender(<Timeline rows={releaseTimeline(T0)} now={T0} selectedId="write/1" onSelect={vi.fn()} />);

        expect(bar('Write')).toHaveAttribute('aria-selected', 'true');
    });

    it('marks nothing as selectable, and selects nothing, without onSelect or selectedId', async () => {
        const user = userEvent.setup();

        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        await user.click(bar('Collect'));
        act(() => bar('Collect').focus());
        await user.keyboard('{Enter}');

        expect(bar('Collect')).not.toHaveAttribute('aria-selected');
    });
});

describe('Timeline keyboard', () => {
    const focused = () => document.activeElement as HTMLElement;
    const focusedName = () => focused().getAttribute('aria-label');

    it('is one tab stop, the first row, until focus moves inside it', async () => {
        const user = userEvent.setup();

        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        const stops = [...document.querySelectorAll('[role="row"], [role="gridcell"]')].filter(
            (element) => element.getAttribute('tabindex') === '0',
        );

        expect(stops).toEqual([row('Collect')]);

        await user.tab();
        expect(focused()).toBe(screen.getByRole('button', { name: 'Zoom in' }));

        await user.tab();
        expect(focused()).toBe(row('Collect'));

        await user.keyboard('{ArrowDown}');

        expect(row('Draft')).toHaveAttribute('tabindex', '0');
        expect(row('Collect')).toHaveAttribute('tabindex', '-1');
    });

    it('moves between rows with Up, Down, Home and End', async () => {
        const user = userEvent.setup();

        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        act(() => row('Collect').focus());
        await user.keyboard('{ArrowDown}{ArrowDown}');
        expect(focusedName()).toBe('Outline');

        await user.keyboard('{ArrowUp}');
        expect(focusedName()).toBe('Draft');

        await user.keyboard('{End}');
        expect(focusedName()).toBe('Sign-off');

        await user.keyboard('{ArrowDown}');
        expect(focusedName()).toBe('Sign-off');

        await user.keyboard('{Home}');
        expect(focusedName()).toBe('Collect');
    });

    it('collapses a row with Left, then goes to its parent; expands with Right, then goes to its first bar', async () => {
        const user = userEvent.setup();

        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        act(() => row('Outline').focus());
        await user.keyboard('{ArrowLeft}');
        expect(focusedName()).toBe('Draft');

        await user.keyboard('{ArrowLeft}');
        expect(row('Draft')).toHaveAttribute('aria-expanded', 'false');
        expect(focusedName()).toBe('Draft');

        await user.keyboard('{ArrowRight}');
        expect(row('Draft')).toHaveAttribute('aria-expanded', 'true');

        await user.keyboard('{ArrowRight}');
        expect(focused().dataset.barId).toBe('draft/1');
    });

    it('toggles a row that holds others with Enter', async () => {
        const user = userEvent.setup();

        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        act(() => row('Verify').focus());
        await user.keyboard('{Enter}');
        expect(row('Verify')).toHaveAttribute('aria-expanded', 'false');

        await user.keyboard(' ');
        expect(row('Verify')).toHaveAttribute('aria-expanded', 'true');

        act(() => row('Edit').focus());
        await user.keyboard('{Enter}');
        expect(focusedName()).toBe('Edit');
    });

    it('moves along a row’s bars in time order with Right, Left, Home and End, and back to the row', async () => {
        const user = userEvent.setup();

        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        act(() => row('Links').focus());
        await user.keyboard('{ArrowRight}');
        expect(focused().dataset.barId).toBe('links/1');

        await user.keyboard('{ArrowRight}');
        expect(focused().dataset.barId).toBe('check-links/1');

        await user.keyboard('{End}');
        expect(focused().dataset.barId).toBe('check-links/2');

        await user.keyboard('{ArrowRight}');
        expect(focused().dataset.barId).toBe('check-links/2');

        await user.keyboard('{Home}');
        expect(focused().dataset.barId).toBe('links/1');

        await user.keyboard('{ArrowLeft}');
        expect(focused()).toBe(row('Links'));
    });

    it('moves from a bar to the nearest bar in time on the row above or below, or to that row', async () => {
        const user = userEvent.setup();

        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        act(() => bar('Edit (stage), visit 2').focus());
        await user.keyboard('{ArrowDown}');
        expect(focused().dataset.barId).toBe('verify/2');

        await user.keyboard('{ArrowUp}{ArrowUp}');
        expect(focused().dataset.barId).toBe('write/1');

        const rows: TimelineRow[] = [
            { id: 'a', name: 'A', bars: [{ id: 'a/1', name: 'A', status: 'done', start: at(0), end: at(5) }] },
            { id: 'b', name: 'B', bars: [] },
        ];

        render(<Timeline rows={rows} now={T0} label="Other" />);

        act(() => screen.getByRole('gridcell', { name: /^A,/ }).focus());
        await user.keyboard('{ArrowDown}');
        expect(focusedName()).toBe('B');
    });

    it('gives the tab stop to the collapsed row when the row with it is collapsed away', async () => {
        const user = userEvent.setup();

        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        act(() => row('Outline').focus());
        await user.click(screen.getByRole('button', { name: 'Collapse Draft' }));

        expect(row('Draft')).toHaveAttribute('tabindex', '0');
        expect(row('Collect')).toHaveAttribute('tabindex', '-1');
    });

    it('leaves other keys alone', async () => {
        const user = userEvent.setup();
        const onKeyDown = vi.fn();

        render(
            <div onKeyDown={(event) => onKeyDown(event.defaultPrevented)}>
                <Timeline rows={releaseTimeline(T0)} now={T0} />
            </div>,
        );

        act(() => row('Collect').focus());
        await user.keyboard('a');
        act(() => bar('Collect').focus());
        await user.keyboard('a');

        expect(onKeyDown.mock.calls).toEqual([[false], [false]]);
    });
});

/*
 | A loop that never ends would hang the test run rather than fail it.
 | Each read of a Map, or of a zone's offset, spends from a budget, and one
 | past it throws, so such a loop fails the test that runs it.
 */
function withinBudget<T>(read: () => T, calls = 5_000_000): T {
    let left = calls;
    const spend = () => {
        left -= 1;

        if (left < 0) {
            throw new Error(`More than ${calls} reads: a loop that does not end.`);
        }
    };
    const get = Map.prototype.get;
    const offset = Date.prototype.getTimezoneOffset;
    const spies = [
        vi.spyOn(Map.prototype, 'get').mockImplementation(function (this: Map<unknown, unknown>, key: unknown) {
            spend();

            return get.call(this, key);
        }),
        vi.spyOn(Date.prototype, 'getTimezoneOffset').mockImplementation(function (this: Date) {
            spend();

            return offset.call(this);
        }),
    ];

    try {
        return read();
    } finally {
        spies.forEach((spy) => spy.mockRestore());
    }
}

const done = (id: string, from = 0, to = 10): RunPart => ({ id, name: id, status: 'done', start: at(from), end: at(to) });

describe('Timeline with an id used twice', () => {
    /*
     | A host that uses stage names as ids may send a group and a stage in it
     | under one id. The first row of an id is drawn, with its own bars; a
     | later one is left out, with the rows under it, and named in a warning.
     */
    it('draws the first row of an id with its own bars, and warns of the later one', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const rows: TimelineRow[] = [
            {
                id: 'run',
                name: 'Run',
                bars: [done('run/1', 0, 30)],
                children: [
                    {
                        id: 'deploy',
                        name: 'Deploy (group)',
                        bars: [done('grp', 0, 20)],
                        children: [{ id: 'deploy', name: 'Deploy (stage)', bars: [done('stg', 5, 15)] }],
                    },
                ],
            },
        ];

        render(<Timeline rows={rows} now={T0} timeZone="UTC" />);

        expect(rowNames()).toEqual(['Run', 'Deploy (group)']);
        expect(row('Deploy (group)').querySelector('[data-bar-id="grp"]')).toBeInTheDocument();
        expect(document.querySelector('[data-bar-id="stg"]')).not.toBeInTheDocument();
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('"deploy"'));
    });

    it('does not hang the tab stop when a row is nested under its own id', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        const rows: TimelineRow[] = [
            {
                id: 'F',
                name: 'F',
                bars: [done('f')],
                children: [
                    {
                        id: 'X',
                        name: 'X',
                        bars: [done('x')],
                        children: [{ id: 'Y', name: 'Y', bars: [done('y')], children: [{ id: 'X', name: 'X again', bars: [done('x2')] }] }],
                    },
                ],
            },
        ];

        render(<Timeline rows={rows} now={T0} />);

        withinBudget(() => {
            act(() => row('Y').focus());
            fireEvent.click(within(row('F')).getByRole('button'));
        });

        expect(row('F')).toHaveAttribute('tabindex', '0');
    });

    /* The row with the tab stop is collapsed away, then the next update nests a second X under Y. */
    it('does not hang when an update nests a row under its own id while it holds the tab stop', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        const rows = (again: boolean): TimelineRow[] => [
            {
                id: 'F',
                name: 'F',
                bars: [done('f')],
                children: [
                    {
                        id: 'X',
                        name: 'X',
                        bars: [done('x')],
                        children: [
                            { id: 'Y', name: 'Y', bars: [done('y')], children: again ? [{ id: 'X', name: 'X again', bars: [] }] : [] },
                        ],
                    },
                ],
            },
        ];
        const { rerender } = render(<Timeline rows={rows(false)} now={T0} />);

        act(() => row('X').focus());
        fireEvent.click(within(row('F')).getByRole('button'));

        withinBudget(() => rerender(<Timeline rows={rows(true)} now={T0} />));

        expect(row('F')).toHaveAttribute('tabindex', '0');
    });

    /* A bar id first on a shown row, then again on a row collapsed away. */
    it('moves along the bars of a row whose bar id comes again on a row collapsed away', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        const errors: unknown[] = [];
        const onError = (event: ErrorEvent) => {
            errors.push(event.error);
            event.preventDefault();
        };
        const rows: TimelineRow[] = [
            { id: 'C', name: 'C', bars: [done('dup', 0, 5), done('c2', 6, 9)] },
            { id: 'A', name: 'A', bars: [done('a')], children: [{ id: 'B', name: 'B', bars: [done('dup', 1, 2)] }] },
        ];

        window.addEventListener('error', onError);

        try {
            render(<Timeline rows={rows} now={T0} defaultCollapsed={['A']} />);

            const first = within(row('C')).getAllByRole('gridcell')[0];

            act(() => first.focus());
            fireEvent.keyDown(first, { key: 'ArrowRight' });

            expect(errors).toEqual([]);
            expect((document.activeElement as HTMLElement).dataset.barId).toBe('c2');
        } finally {
            window.removeEventListener('error', onError);
        }
    });
});

describe('Timeline with rows of any shape', () => {
    /* A group with no visits of its own, as a JSON API may send it: no bars, or bars null. */
    it('draws a row sent without bars, or with bars null, and the rows under it', () => {
        const rows = [
            { id: 'g', name: 'G', children: [{ id: 's', name: 'S', bars: [done('s/1')] }] },
            { id: 'n', name: 'N', bars: null },
        ] as unknown as TimelineRow[];

        render(<Timeline rows={rows} now={T0} />);

        expect(rowNames()).toEqual(['G', 'S', 'N']);
    });

    /* A chain of groups: each row holds the next. */
    const chain = (depth: number, live = false): TimelineRow[] => {
        let rows: TimelineRow[] = [
            {
                id: `r${depth - 1}`,
                name: `r${depth - 1}`,
                bars: [
                    live
                        ? { id: `b${depth - 1}`, name: 'Leaf', status: 'running', start: at(-60) }
                        : done(`b${depth - 1}`),
                ],
            },
        ];

        for (let level = depth - 2; level >= 0; level -= 1) {
            rows = [{ id: `r${level}`, name: `r${level}`, bars: [done(`b${level}`, -60, -50)], children: rows }];
        }

        return rows;
    };

    it('draws a chain of rows 10,000 deep, collapsed at the top', () => {
        render(<Timeline rows={chain(10_000)} defaultCollapsed={['r0']} now={T0} />);

        expect(screen.getByRole('button', { name: /^Expand r0, 9999 rows inside/ })).toBeInTheDocument();
    });

    /*
     | A tick draws again only what moved: its work grows with the rows
     | shown, not with how deep they nest. Counted in the Map reads a tick
     | makes rather than timed, so a busy machine cannot pass or fail it:
     | four times the rows may take about four times the reads, not sixteen.
     */
    it('ticks a chain 2,000 deep in about four times the reads of a chain 500 deep', () => {
        const reads = (depth: number) => {
            const rows = chain(depth, true);
            const { rerender, unmount } = render(<Timeline rows={rows} now={T0} timeZone="UTC" />);
            const get = vi.spyOn(Map.prototype, 'get');

            rerender(<Timeline rows={rows} now={T0 + 1_000} timeZone="UTC" />);

            const count = get.mock.calls.length;

            get.mockRestore();
            unmount();

            return count;
        };

        expect(reads(2_000) / reads(500)).toBeLessThan(8);
    });
});

describe('Timeline at the ends of what a Date holds', () => {
    const FURTHEST = 8.64e15;
    const edge = (start: number, end: number): TimelineRow[] => [
        { id: 'r', name: 'R', bars: [{ id: 'b', name: 'B', status: 'done', start, end }] },
    ];

    it.each([undefined, 'UTC', 'America/New_York', 'Asia/Kolkata'])(
        'draws a bar a second from either end of what a Date holds, in %s',
        (timeZone) => {
            withinBudget(() => {
                const { unmount } = render(<Timeline rows={edge(FURTHEST - 1_000, FURTHEST - 500)} now={T0} timeZone={timeZone} />);

                expect(document.querySelector('[data-bar-id="b"]')).toBeInTheDocument();
                unmount();

                render(<Timeline rows={edge(-FURTHEST, -FURTHEST + 500)} now={T0} timeZone={timeZone} />);

                expect(document.querySelector('[data-bar-id="b"]')).toBeInTheDocument();
            });
        },
    );

    it('draws a live bar that runs up to the last moment a Date holds', () => {
        const rows: TimelineRow[] = [
            { id: 'r', name: 'R', bars: [{ id: 'b', name: 'B', status: 'running', start: FURTHEST - 10_000 }] },
        ];

        withinBudget(() => render(<Timeline rows={rows} now={FURTHEST} timeZone="UTC" />));

        expect(document.querySelector('[data-bar-id="b"]')).toHaveAttribute('data-live', 'true');
    });

    /* Epoch nanoseconds, as OpenTelemetry sends a span's start, and a number far past any Date. */
    it.each([undefined, 'UTC'])('leaves out moments in epoch nanoseconds or past what a Date holds, in %s', (timeZone) => {
        withinBudget(() =>
            render(
                <Timeline
                    rows={[
                        { id: 'r', name: 'R', bars: [{ id: 'b', name: 'B', status: 'done', start: 1_766_412_187_000_000_000, end: 1_766_412_188_000_000_000 }] },
                        { id: 's', name: 'S', bars: [{ id: 'c', name: 'C', status: 'done', start: 1e20, end: 1e20 + 1_000 }] },
                    ]}
                    now={T0}
                    timeZone={timeZone}
                />,
            ),
        );

        expect(screen.getByText('Nothing to show yet.')).toBeInTheDocument();
    });
});

describe('Timeline as the clock ticks', () => {
    /* Most ticks move only the live bars: the window grows in steps, ahead of now. */
    /* Write starts well into the run: a window that grew each tick would move it, as it would not the first bar. */
    it('keeps a finished bar where it is as a live bar ticks', () => {
        vi.useFakeTimers({ now: T0 });
        render(<Timeline rows={releaseTimeline(T0)} timeZone="UTC" />);

        const left = style(bar('Write'), 'left');
        const width = style(bar('Write'), 'width');

        act(() => {
            vi.advanceTimersByTime(1_000);
        });

        expect(style(bar('Write'), 'left')).toBe(left);
        expect(style(bar('Write'), 'width')).toBe(width);
        expect(bar('Sign-off')).toHaveAccessibleName(/still going, 21s$/);
    });

    /* Zoomed in on a live run, what is in view stays where it is, a step of the window or not. */
    it('keeps a zoomed live view on the moments in view as the clock ticks', () => {
        vi.useFakeTimers({ now: T0 });
        render(<Timeline rows={releaseTimeline(T0)} timeZone="UTC" />);

        const scroller = document.querySelector<HTMLElement>('[data-slot="timeline-scroller"]')!;
        const zoomIn = screen.getByRole('button', { name: 'Zoom in' });

        fireEvent.click(zoomIn);
        fireEvent.click(zoomIn);
        fireEvent.click(zoomIn);
        scroller.scrollLeft = 3_000;
        fireEvent.scroll(scroller);

        const inView = () => style(bar('Edit (stage), visit 2'), 'left') - scroller.scrollLeft;
        const before = inView();

        act(() => {
            vi.advanceTimersByTime(3_000);
        });

        expect(inView()).toBe(before);

        /* Past a step of the window: to a thousandth of a pixel, as moments of 1.8e12 ms keep about that. */
        act(() => {
            vi.advanceTimersByTime(30_000);
        });

        expect(inView()).toBeCloseTo(before, 2);
    });
});

describe('Timeline’s row toggle', () => {
    /* A click on the toggle leaves focus on the row, so the arrow keys go on working. */
    it('keeps the arrow keys working after a click on a row’s toggle', async () => {
        const user = userEvent.setup();

        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        await user.click(screen.getByRole('button', { name: 'Collapse Draft' }));

        expect(document.activeElement).toBe(row('Draft'));

        await user.keyboard('{ArrowDown}');

        expect(document.activeElement).toBe(row('Edit'));
    });
});

describe('Timeline’s scroller', () => {
    /*
     | Focus scrolls a row into view: the scroller is padded by the sticky
     | header's height, its two rows and the 1px edge under them, and by the
     | row panel's width, so the row lands clear of both, not under them.
     */
    it('pads what it scrolls into view by the sticky header and the row panel', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        const scroller = document.querySelector<HTMLElement>('[data-slot="timeline-scroller"]')!;

        expect(scroller.style.scrollPaddingTop).toBe('49px');
        expect(scroller.style.scrollPaddingLeft).toBe(`${ROW_PANEL_PX}px`);
    });

    /* On a phone the row panel takes at most 40% of the box, leaving the axis the rest. */
    it.each([320, 375])('gives the axis most of a box %ipx wide', (viewport) => {
        const box = viewport - 32;

        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(box);
        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        const header = within(row('Collect')).getByRole('rowheader');
        const panel = parseFloat(header.style.width);

        expect(panel).toBeLessThanOrEqual(0.4 * box);
        expect(box - panel).toBeGreaterThanOrEqual(0.5 * box);
    });

    it('keeps the Now marker inside the axis', () => {
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(343);
        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        const marker = document.querySelector<HTMLElement>('[data-part="now-marker"]')!;
        const track = style(document.querySelector<HTMLElement>('[data-slot="timeline-content"]')!, 'width') -
            parseFloat(within(row('Collect')).getByRole('rowheader').style.width);
        const half = parseFloat(marker.style.width) / 2;

        expect(half).toBeGreaterThan(0);
        expect(style(marker, 'left') + half).toBeLessThanOrEqual(track);
        expect(style(marker, 'left') - half).toBeGreaterThanOrEqual(0);
    });
});

describe('Timeline on a touch screen', () => {
    /* A tooltip does not open on a tap: the bar's details open in a popover. */
    it('opens a bar’s details on a tap, its reason with them', async () => {
        const user = userEvent.setup();

        render(<Timeline rows={releaseTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        await user.pointer({ keys: '[TouchA]', target: bar('check-links (command), Failed') });

        const details = await screen.findByRole('dialog');

        expect(details).toHaveTextContent('check-links');
        expect(details).toHaveTextContent('Failed');
        expect(details).toHaveTextContent('From 1:55:41 PM to 1:57:03 PM');
        expect(details).toHaveTextContent('1m 22s');
        expect(details).toHaveTextContent('These links answered 404');
    });

    it('selects a bar on a tap as well, with onSelect', async () => {
        const user = userEvent.setup();
        const onSelect = vi.fn();

        render(<Timeline rows={releaseTimeline(T0)} now={T0} onSelect={onSelect} />);

        await user.pointer({ keys: '[TouchA]', target: bar('Collect') });

        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(await screen.findByRole('dialog')).toHaveTextContent('Collect');
    });
});

describe('Timeline’s ids and text from the data', () => {
    /* An id with a space in it, named by aria-describedby, would point at other elements on the page. */
    it('describes a bar by its own reason, whatever its id', () => {
        render(
            <>
                <p id="host-note">Approved by the security team</p>
                <Timeline
                    rows={[
                        {
                            id: 'r',
                            name: 'R',
                            bars: [{ id: 'x host-note y', name: 'Check', status: 'failed', start: at(0), end: at(5), reason: 'Exit 1' }],
                        },
                    ]}
                    now={T0}
                />
            </>,
        );

        expect(screen.getByRole('gridcell')).toHaveAccessibleDescription('Exit 1');
    });

    /* A right-to-left override runs to the end of what it is in, reversing the words after it. */
    it('isolates names from the data, and keeps bidirectional controls out of titles and labels', async () => {
        const rows: TimelineRow[] = [
            {
                id: 'g',
                name: 'Gate\u202E',
                bars: [{ id: 'g/2', name: 'Approve\u202E', caption: 'gate', visit: 2, status: 'failed', start: at(0), end: at(5) }],
                children: [{ id: 's', name: 'S', bars: [done('s/1')] }],
            },
        ];

        render(<Timeline rows={rows} now={T0} timeZone="UTC" defaultCollapsed={['g']} />);

        const toggle = within(row('Gate')).getByRole('button');
        const cell = screen.getByRole('gridcell');

        expect(toggle.title).not.toContain('\u202E');
        expect(toggle.getAttribute('aria-label')).not.toContain('\u202E');
        expect(row('Gate').getAttribute('aria-label')).not.toContain('\u202E');
        expect(cell.getAttribute('aria-label')).toBe('Approve (gate), visit 2, Failed, from 2:00:00 PM to 2:00:05 PM, 5s');

        act(() => cell.focus());

        const tooltip = await screen.findByRole('tooltip');
        const isolated = [...tooltip.querySelectorAll('[dir="auto"]')].map((element) => element.textContent);

        expect(isolated).toContain('Approve\u202E');
        expect(tooltip.textContent).toContain('Approve\u202E (gate), visit 2');
    });

    /* A JSON API may number its rows: a finite number is an id too, held as its text. */
    it('draws and selects a row and a bar whose ids are numbers, giving the host its own objects', () => {
        const onSelect = vi.fn();
        const rows = [
            { id: 1, name: 'One', bars: [{ id: 2, name: 'Two', status: 'done', start: at(0), end: at(5) }] },
        ] as unknown as TimelineRow[];

        render(<Timeline rows={rows} now={T0} timeZone="UTC" onSelect={onSelect} />);

        const cell = screen.getByRole('gridcell', { name: /^Two/ });

        expect(row('One')).toBeInTheDocument();

        fireEvent.click(cell);

        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(onSelect.mock.calls[0][0]).toBe(rows[0].bars[0]);
        expect(onSelect.mock.calls[0][1]).toBe(rows[0]);
        expect(cell).toHaveAttribute('aria-selected', 'true');

        act(() => cell.focus());
        fireEvent.keyDown(cell, { key: 'Enter' });

        expect(onSelect).toHaveBeenCalledTimes(2);

        fireEvent.keyDown(cell, { key: 'ArrowLeft' });

        expect(row('One')).toHaveFocus();
    });

    /* A JSON host that holds the selection hands back the id onSelect gave it: a number, read as its text. */
    it('marks the bar whose numeric id the host holds as selected', () => {
        const rows = [
            { id: 1, name: 'One', bars: [{ id: 2, name: 'Two', status: 'done', start: at(0), end: at(5) }] },
        ] as unknown as TimelineRow[];

        render(<Timeline rows={rows} now={T0} timeZone="UTC" selectedId={2 as never} />);

        expect(screen.getByRole('gridcell', { name: /^Two/ })).toHaveAttribute('aria-selected', 'true');
    });
});

/*
 | Zoomed in, a live run's growing window keeps the axis's scale. Rows of
 | another run (another first row, or another first start) are not that:
 | they start at Fit.
 */
describe('Timeline with another run', () => {
    const contentWidth = () =>
        parseFloat(document.querySelector<HTMLElement>('[data-slot="timeline-content"]')!.style.width) - ROW_PANEL_PX;

    it('starts another run at no less than its fitted width', () => {
        const { rerender } = render(<Timeline rows={finishedTimeline(T0)} now={T0} timeZone="UTC" />);

        fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
        rerender(<Timeline rows={checksTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(contentWidth()).toBeGreaterThanOrEqual(TRACK_FALLBACK_PX);
    });

    it('starts another run at Fit, a longer one as well', () => {
        const { rerender } = render(<Timeline rows={finishedTimeline(T0)} now={T0} timeZone="UTC" />);

        fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));

        expect(contentWidth()).toBe(2 * TRACK_FALLBACK_PX);

        rerender(<Timeline rows={nightlyTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(contentWidth()).toBe(TRACK_FALLBACK_PX);
        expect(screen.getByRole('button', { name: 'Fit the whole run' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Zoom out' })).toBeDisabled();
    });

    /* The header draws the ticks near the view scrolled to: another run's view is its start. */
    it('draws the header of another run after a zoomed, scrolled view', () => {
        const { rerender } = render(<Timeline rows={finishedTimeline(T0)} now={T0} timeZone="UTC" />);

        for (let i = 0; i < 3; i += 1) {
            fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
        }

        const scroller = document.querySelector<HTMLElement>('[data-slot="timeline-scroller"]')!;

        scroller.scrollLeft = 6 * TRACK_FALLBACK_PX;
        fireEvent.scroll(scroller);
        rerender(<Timeline rows={nightlyTimeline(T0)} now={T0} timeZone="UTC" />);

        expect(labels('tick').length).toBeGreaterThan(0);
        expect(labels('major').length).toBeGreaterThan(0);
    });

    /* The same run, zoomed in, whose window shrinks: a live bar that stops with no end becomes a mark at its start. */
    it('keeps the same run no narrower than its fitted width when its window shrinks', () => {
        const rows = (status: string): TimelineRow[] => [
            { id: 'a', name: 'A', bars: [{ id: 'a/1', name: 'a', status: 'done', start: at(0), end: at(60) }] },
            { id: 'b', name: 'B', bars: [{ id: 'b/1', name: 'b', status: status as never, start: at(30) }] },
        ];
        const { rerender } = render(<Timeline rows={rows('running')} now={T0 + 3_600_000} timeZone="UTC" />);

        fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
        rerender(<Timeline rows={rows('failed')} now={T0 + 3_600_000} timeZone="UTC" />);

        expect(contentWidth()).toBeGreaterThanOrEqual(TRACK_FALLBACK_PX);
    });
});

/* Live bars grow into the now line; nothing about them loops for as long as the run is live. */
describe('Timeline’s live bars', () => {
    it('draws no looping pulse on the live bars of a run of 100 live rows', () => {
        const rows: TimelineRow[] = Array.from({ length: 100 }, (_, i) => ({
            id: `r${i}`,
            name: `Row ${i}`,
            bars: [{ id: `b${i}`, name: `b${i}`, status: 'running', start: at(-200) }],
        }));

        render(<Timeline rows={rows} now={T0} timeZone="UTC" />);

        expect(document.querySelectorAll('[data-part="live-edge"]')).toHaveLength(100);
        expect(document.querySelectorAll('[class*="animate-"]')).toHaveLength(0);
    });

    const liveSince = (seconds: number): TimelineRow[] => [
        { id: 'a', name: 'A', bars: [{ id: 'a/1', name: 'Build', status: 'done', start: at(-3_600), end: at(-1_800) }] },
        { id: 'b', name: 'B', bars: [{ id: 'b/1', name: 'Live', status: 'needs-person', start: at(-seconds) }] },
    ];
    const edgeOf = (cell: HTMLElement) => cell.querySelector<HTMLElement>('[data-part="live-edge"]')!;

    /* A bar drawn 4px wide has 2px inside its 1px border: the growing end takes at most half of that. */
    it('leaves at least half of a narrow live bar in its status colour', () => {
        render(<Timeline rows={liveSince(2)} now={T0} timeZone="UTC" />);

        const cell = bar('Live');

        expect(parseFloat(edgeOf(cell).style.width)).toBeGreaterThan(0);
        expect(parseFloat(edgeOf(cell).style.width)).toBeLessThanOrEqual((parseFloat(cell.style.width) - 2) / 2);
    });

    it('draws the growing end of a wide live bar 4px wide', () => {
        render(<Timeline rows={liveSince(900)} now={T0} timeZone="UTC" />);

        expect(parseFloat(bar('Live').style.width)).toBeGreaterThan(20);
        expect(edgeOf(bar('Live')).style.width).toBe('4px');
    });
});

/*
 | A reason is whatever a command wrote, as long as it is: the popover a
 | tap opens holds all of it, scrolling within the screen; the tooltip
 | holds the start of it; the bar's description, all of it.
 */
describe('Timeline with a long reason', () => {
    const reason = Array.from({ length: 3_000 }, (_, i) => `word${i}`).join(' ');
    const rows: TimelineRow[] = [
        { id: 'r', name: 'R', bars: [{ id: 'b', name: 'check', status: 'failed', start: at(0), end: at(60), reason }] },
    ];

    it('keeps a long reason in a popover that scrolls and wraps, all of it', async () => {
        const user = userEvent.setup();

        render(<Timeline rows={rows} now={T0} timeZone="UTC" />);
        await user.pointer({ keys: '[TouchA]', target: screen.getByRole('gridcell') });

        const dialog = await screen.findByRole('dialog');

        expect(dialog.className).toMatch(/\boverflow-y-auto\b/);
        expect(dialog.className).toMatch(/\bmax-h-\[min\(20rem,var\(--radix-popover-content-available-height\)\)\]/);
        expect(dialog.className).toContain('[overflow-wrap:anywhere]');
        expect(dialog).toHaveTextContent('word2999');
    });

    /* While the tooltip is open, Radix adds its text to the bar's description, after the reason's own. */
    it('cuts a long reason in the tooltip, and keeps all of it in the bar’s description', async () => {
        render(<Timeline rows={rows} now={T0} timeZone="UTC" />);

        expect(screen.getByRole('gridcell')).toHaveAccessibleDescription(reason);

        act(() => screen.getByRole('gridcell').focus());

        const tooltip = await screen.findByRole('tooltip');

        expect(tooltip.textContent!.length).toBeLessThan(1_000);
        expect(tooltip).toHaveTextContent('word0 word1 word2');
        expect(tooltip.textContent).toContain('…');
    });
});

/*
 | A run of thousands of rows draws 2,000 of them, in reading order (rows
 | in a collapsed row do not count), and a button for the next 2,000.
 */
describe('Timeline with many rows', () => {
    const many = (count: number, prefix = 'r'): TimelineRow[] =>
        Array.from({ length: count }, (_, i) => ({
            id: `${prefix}${i}`,
            name: `Row ${prefix}${i}`,
            bars: [{ id: `${prefix}b${i}`, name: `b${i}`, status: 'running', start: at(-200) }],
        }));
    const drawnRows = () => document.querySelectorAll('[role="row"]').length;
    const more = () => document.querySelector<HTMLButtonElement>('[data-part="more-rows"] button');
    const announced = () => document.querySelector('[data-part="rows-announcer"]')!.textContent;

    it('draws at most 2,000 rows of a live run of 5,000, and a button for more', () => {
        render(<Timeline rows={many(5_000)} now={T0} timeZone="UTC" className="h-96" />);

        expect(drawnRows()).toBe(2_000);
        expect(more()).toHaveTextContent('Show 2,000 more rows');
        /* A style of its own: in a shadow root, Tailwind's border style variable is not set. */
        expect(document.querySelector('[data-part="more-rows"]')).toHaveClass('border-t', 'border-solid');
        expect(document.querySelector('[data-row-id="r1999"]')).not.toBeNull();
        expect(document.querySelector('[data-row-id="r2000"]')).toBeNull();
    });

    it('adds the next 2,000 rows at a press of the button, and says how many it added', () => {
        render(<Timeline rows={many(5_000)} now={T0} timeZone="UTC" className="h-96" />);

        expect(announced()).toBe('');

        fireEvent.click(more()!);

        expect(drawnRows()).toBe(4_000);
        expect(announced()).toBe('2,000 more rows shown, 4,000 of 5,000.');
        expect(more()).toHaveTextContent('Show 1,000 more rows');

        fireEvent.click(more()!);

        expect(drawnRows()).toBe(5_000);
        expect(announced()).toBe('1,000 more rows shown, all 5,000.');
        expect(more()).toBeNull();
        expect(document.querySelector('[data-row-id="r4000"]')).toHaveFocus();
    });

    it('counts only the rows shown toward the 2,000', () => {
        const rows: TimelineRow[] = [{ id: 'g', name: 'G', bars: [], children: many(3_000, 'c') }, ...many(1_500)];

        render(<Timeline rows={rows} now={T0} timeZone="UTC" className="h-96" defaultCollapsed={['g']} />);

        expect(drawnRows()).toBe(1_501);
        expect(more()).toBeNull();
    });

    /* jsdom lays nothing out: the box is given a height, and each row a place 33px under the one before it. */
    it('moves the labels of the rows in view only, as the axis scrolls', () => {
        const ROW = 33;
        const rows: TimelineRow[] = Array.from({ length: 300 }, (_, i) => ({
            id: `r${i}`,
            name: `Row ${i}`,
            bars: [done(`b${i}`, 0, 600)],
        }));

        render(<Timeline rows={rows} now={T0} timeZone="UTC" className="h-96" />);

        const scroller = document.querySelector<HTMLElement>('[data-slot="timeline-scroller"]')!;

        Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 200 });
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            const id = this.getAttribute('data-row-id');
            const top = id === null ? 0 : 49 + Number(id.slice(1)) * ROW - scroller.scrollTop;
            const height = id === null ? 200 : ROW;

            return { top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
        });
        fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
        scroller.scrollTop = 100 * ROW;
        scroller.scrollLeft = 300;
        fireEvent.scroll(scroller);

        const moved = [...document.querySelectorAll<HTMLElement>('[role="gridcell"] [data-part="label"]')].filter(
            (label) => label.style.transform !== '',
        );

        expect(moved.length).toBeGreaterThan(0);
        expect(moved.length).toBeLessThanOrEqual(10);
    });

    /*
     | A box with no fixed height is as tall as its rows, and the page
     | scrolls instead: the rows in view are those in the box and on the
     | screen. Here the box starts at the page's top, runs 300 rows of 33px
     | down, and the screen is 200px tall.
     */
    describe('in a box as tall as its rows', () => {
        const ROW = 33;
        const BOX = 49 + 300 * ROW;
        const screenHeight = window.innerHeight;
        const rows: TimelineRow[] = Array.from({ length: 300 }, (_, i) => ({
            id: `r${i}`,
            name: `Row ${i}`,
            bars: [done(`b${i}`, 0, 600)],
        }));
        let pageScroll = 0;
        const movedRows = () =>
            [...document.querySelectorAll<HTMLElement>('[role="gridcell"] [data-part="label"]')]
                .filter((label) => label.style.transform !== '')
                .map((label) => label.closest('[role="row"]')!.getAttribute('data-row-id'));
        const zoomedAndScrolled = () => {
            const scroller = document.querySelector<HTMLElement>('[data-slot="timeline-scroller"]')!;

            Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: BOX });
            Object.defineProperty(window, 'innerHeight', { configurable: true, value: 200 });
            vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
                const id = this.getAttribute('data-row-id');
                const top = (id === null ? 0 : 49 + Number(id.slice(1)) * ROW) - pageScroll;
                const height = id === null ? BOX : ROW;

                return { top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
            });
            fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
            scroller.scrollLeft = 300;
            fireEvent.scroll(scroller);
        };

        afterEach(() => {
            Object.defineProperty(window, 'innerHeight', { configurable: true, value: screenHeight });
            pageScroll = 0;
        });

        it('moves the labels of the rows on the screen only', () => {
            render(<Timeline rows={rows} now={T0} timeZone="UTC" />);
            zoomedAndScrolled();

            expect(movedRows().length).toBeGreaterThan(0);
            expect(movedRows().length).toBeLessThanOrEqual(10);
        });

        it('moves the labels of the rows a scroll of the page brings onto the screen', async () => {
            render(<Timeline rows={rows} now={T0} timeZone="UTC" />);
            zoomedAndScrolled();

            expect(movedRows()).toContain('r0');
            expect(movedRows()).not.toContain('r101');

            pageScroll = 100 * ROW;
            fireEvent.scroll(window);
            await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

            expect(movedRows()).toContain('r101');
            expect(movedRows()).not.toContain('r0');
        });

        it('leaves no listener on the window once it is gone', () => {
            const add = vi.spyOn(window, 'addEventListener');
            const remove = vi.spyOn(window, 'removeEventListener');
            const { unmount } = render(<Timeline rows={rows} now={T0} timeZone="UTC" />);
            const added = add.mock.calls.filter(([type]) => type === 'scroll' || type === 'resize');
            const capture = (options: unknown) => Boolean(typeof options === 'object' && options !== null ? (options as AddEventListenerOptions).capture : options);

            expect(added.map(([type]) => type).sort()).toEqual(['resize', 'scroll']);

            unmount();

            for (const [type, listener, options] of added) {
                expect(
                    remove.mock.calls.some(([t, l, o]) => t === type && l === listener && capture(o) === capture(options)),
                ).toBe(true);
            }
        });
    });
});

/*
 | A host's JSON may send any value where text goes: a structured error as
 | a reason, a localised name as an object. Each is read once, as text (a
 | number written out, anything else as none), and a name with no text
 | falls back to the id; `onSelect` still gets the host's own objects.
 */
describe('Timeline with text that is not a string', () => {
    const failing = (extra: object): TimelineRow[] => [
        {
            id: 'r',
            name: 'R',
            bars: [{ id: 'b', name: 'check', status: 'failed', start: at(0), end: at(60), ...extra } as RunPart],
        },
    ];

    it.each([
        ['name', { name: { en: 'Build' } }],
        ['reason', { reason: { code: 'E1', message: 'Exit 1' } }],
        ['caption', { caption: { kind: 'command' } }],
    ])('draws a bar whose %s is an object', (_, extra) => {
        render(<Timeline rows={failing(extra)} now={T0} timeZone="UTC" />);

        expect(screen.getByRole('gridcell')).toBeInTheDocument();
    });

    it('opens the tooltip of a bar whose caption is an object', async () => {
        render(<Timeline rows={failing({ caption: { kind: 'command' } })} now={T0} timeZone="UTC" />);
        act(() => screen.getByRole('gridcell').focus());

        expect(await screen.findByRole('tooltip')).toHaveTextContent('check');
    });

    it('names a bar by its id when its name is not text, and selects the host’s own bar', () => {
        const onSelect = vi.fn();
        const rows = failing({ name: { en: 'Build' }, reason: 42 });

        render(<Timeline rows={rows} now={T0} timeZone="UTC" onSelect={onSelect} />);

        const cell = screen.getByRole('gridcell', { name: /^b, Failed, from 2:00:00 PM/ });

        expect(cell).toHaveAccessibleDescription('42');

        fireEvent.click(cell);

        expect(onSelect.mock.calls[0][0]).toBe(rows[0].bars[0]);
    });

    it('names a row by its id when its name is null, empty, an object or missing, and writes a number out', () => {
        const rows = [
            { id: 'n1', name: null, bars: [done('n1/1')] },
            { id: 'n2', name: '', bars: [done('n2/1')] },
            { id: 'n3', name: { en: 'Three' }, bars: [done('n3/1')] },
            { id: 'n4', bars: [done('n4/1')] },
            { id: 'n5', name: 42, bars: [done('n5/1')] },
        ] as unknown as TimelineRow[];

        render(<Timeline rows={rows} now={T0} timeZone="UTC" />);

        expect(rowNames()).toEqual(['n1', 'n2', 'n3', 'n4', '42']);
    });
});

/*
 | A title that joins a name with the timeline's own words sets the name
 | apart (U+2068 … U+2069), so a right-to-left name cannot move the count
 | after it; the marks U+200E, U+200F and U+061C are left out. Accessible
 | names are read in order, and stay plain.
 */
describe('Timeline’s titles', () => {
    it.each([
        ['\u05E9\u05DC\u05D1', '\u05E9\u05DC\u05D1'],
        ['Gate\u200F', 'Gate'],
        ['Gate\u061C', 'Gate'],
        ['\u200EGate', 'Gate'],
    ])('isolates the row name %j in its toggle’s title, without marks', (name, plain) => {
        const rows: TimelineRow[] = [
            { id: 'g', name, bars: [done('g/1')], children: [{ id: 's', name: 'S', bars: [done('s/1')] }] },
        ];

        render(<Timeline rows={rows} now={T0} timeZone="UTC" defaultCollapsed={['g']} />);

        const toggle = document.querySelector<HTMLElement>('[data-part="toggle"]')!;

        expect(toggle.title).toBe(`Expand \u2068${plain}\u2069, 1 row inside`);
        expect(toggle.title).not.toMatch(/[\u200E\u200F\u061C]/);
        expect(toggle.getAttribute('aria-label')).toBe(`Expand ${plain}, 1 row inside`);
    });
});

describe('Timeline’s warning of ids used twice', () => {
    /* 100 ids, each ending in a right-to-left override, each used twice. */
    it('names at most 20 of them, writing their controls as escapes, and counts the rest', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const ids = Array.from({ length: 100 }, (_, i) => `d${i}\u202E`);
        const rows: TimelineRow[] = [...ids, ...ids].map((id, i) => ({ id, name: `Row ${i}`, bars: [done(`b${i}`)] }));

        render(<Timeline rows={rows} now={T0} timeZone="UTC" />);

        const message = warn.mock.calls.map(([text]) => String(text)).join('\n');

        expect(warn).toHaveBeenCalledTimes(1);
        expect(message).not.toContain('\u202E');
        expect(message).toContain('"d0\\u{202E}", "d1\\u{202E}"');
        expect(message).toContain('"d19\\u{202E}", and 80 more, are ids of more than one row.');
        expect(message).not.toContain('"d20');
    });

    it('does no work toward the warning in a production build', () => {
        vi.stubEnv('NODE_ENV', 'production');

        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const stringify = vi.spyOn(JSON, 'stringify');

        render(<Timeline rows={[{ id: 'a', name: 'A', bars: [done('a/1')] }, { id: 'a', name: 'A again', bars: [] }]} now={T0} timeZone="UTC" />);

        expect(warn).not.toHaveBeenCalled();
        // jsdom's own style code stringifies a few arrays of its own while it renders; the ids' key is the rows' ids and the bars' ids.
        expect(stringify.mock.calls.filter(([value]) => Array.isArray(value) && value.some((part) => Array.isArray(part)))).toEqual([]);
        vi.unstubAllEnvs();
    });
});
