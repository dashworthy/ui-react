import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunPart, TimelineRow } from '../../lib/runs/types';
import { ROW_PANEL_PX, Timeline, TRACK_FALLBACK_PX } from './timeline';
import {
    checksTimeline,
    fanOutTimeline,
    finishedTimeline,
    notStartedTimeline,
    releaseDaysTimeline,
    releaseTimeline,
} from './timeline-fixtures';

/** 14:00 UTC on Tuesday, December 22nd 2026. */
const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1_000).toISOString();

/*
 | releaseTimeline(T0) runs from 13:47:00 to now, 14:00:00, as its sign-off
 | still waits: 780 seconds, with 2% of room either side, over the 720px a
 | track takes where nothing can be measured.
 */
const RELEASE = { start: T0 - 795_600, length: 811_200 };
const px = (ms: number, window = RELEASE) => (ms * TRACK_FALLBACK_PX) / window.length;
const x = (moment: number, window = RELEASE) => px(moment - window.start, window);

const row = (name: string) => screen.getByRole('row', { name });
const rowNames = () => screen.getAllByRole('row').map((element) => element.getAttribute('aria-label'));

/** The bar whose accessible name starts with `name`. */
const bar = (name: string) => screen.getByRole('gridcell', { name: new RegExp(`^${name.replace(/[()]/g, '\\$&')}`) });
/** The text of each header part named `part`: `tick` for the bottom row, `major` for the top. */
const labels = (part: string) =>
    [...document.querySelectorAll<HTMLElement>(`[data-part="${part}"]`)].map((element) => element.textContent);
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

        expect(style(collect, 'left')).toBeCloseTo(x(T0 - 780_000), 6);
        expect(style(collect, 'width')).toBeCloseTo(px(72_000), 6);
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
        expect(style(signOff, 'left') + style(signOff, 'width')).toBeCloseTo(x(T0), 6);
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
        expect(style(signOff, 'left') + style(signOff, 'width')).toBeCloseTo(style(nowLine, 'left') - ROW_PANEL_PX, 6);
    });

    it('shows the now line only while a bar is live', () => {
        const { rerender } = render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        expect(style(document.querySelector<HTMLElement>('[data-part="now-line"]')!, 'left')).toBeCloseTo(
            ROW_PANEL_PX + x(T0),
            6,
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
            6,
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
     | slides under the row panel. Its label sticks just right of the panel
     | while any of it shows: the bar clips (it does not scroll), so the
     | sticky label follows the grid's scroll.
     */
    it('keeps the labels of a bar or a header cell that starts under the row panel in view', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        const labelOf = (element: Element) => element.querySelector<HTMLElement>(':scope > [data-part="label"]')!;

        for (const element of [bar('Draft'), document.querySelector('[data-part="major"]')!]) {
            expect(element).toHaveClass('overflow-clip');
            expect(element).not.toHaveClass('overflow-hidden');
            expect(labelOf(element)).toHaveClass('sticky');
            expect(labelOf(element).style.left).toBe(`${ROW_PANEL_PX + 6}px`);
        }
    });

    it('marks now in the header’s top row, clear of the tick labels', () => {
        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        const marker = document.querySelector<HTMLElement>('[data-part="now-marker"]')!;

        expect(style(marker, 'left')).toBeCloseTo(x(T0), 6);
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
        expect(style(bar('Collect'), 'width')).toBeCloseTo(4 * px(72_000), 6);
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
        expect(scroller.scrollLeft).toBeCloseTo(1_120 - TRACK_FALLBACK_PX / 2, 6);

        fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));

        expect(scroller.scrollLeft).toBeCloseTo(200, 6);

        fireEvent.click(screen.getByRole('button', { name: 'Fit the whole run' }));

        expect(scroller.scrollLeft).toBe(0);
    });

    it('fits the run to the width the grid has beside its row panel', () => {
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(ROW_PANEL_PX + 1_000);

        render(<Timeline rows={releaseTimeline(T0)} now={T0} />);

        expect(contentWidth()).toBe(1_000);
        expect(style(bar('Collect'), 'width')).toBeCloseTo((72_000 * 1_000) / RELEASE.length, 6);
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

        expect(style(bar('Collect'), 'width')).toBeCloseTo(px(72_000), 6);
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
