import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
    isEnded,
    isLive,
    mostUrgent,
    RUN_STATUSES,
    RunStatusBadge,
    statusAccentClass,
    statusBadgeVariant,
    statusIcon,
    statusLabel,
} from './status';
import type { RunStatus } from './types';

describe('run statuses', () => {
    /*
     | One order for every view: a person's turn first, then a failure, then
     | a block on something else, then work under way, then the cancelled,
     | the idle and the finished.
     */
    it('lists the seven statuses, most urgent first', () => {
        expect(RUN_STATUSES).toEqual([
            'needs-person',
            'failed',
            'waiting',
            'running',
            'stopped',
            'not-started',
            'done',
        ]);
    });

    it.each([
        [['done', 'running'], 'running'],
        [['running', 'waiting'], 'waiting'],
        [['waiting', 'failed', 'running'], 'failed'],
        [['failed', 'needs-person'], 'needs-person'],
        [['done', 'not-started'], 'not-started'],
        [['not-started', 'stopped'], 'stopped'],
        [['done', 'done'], 'done'],
    ] as const)('takes the most urgent of %j: %s', (statuses, expected) => {
        expect(mostUrgent(statuses)).toBe(expected);
    });

    it('has no most urgent status of none', () => {
        expect(mostUrgent([])).toBeNull();
    });

    it('takes any iterable, such as a set', () => {
        expect(mostUrgent(new Set<RunStatus>(['done', 'failed']))).toBe('failed');
    });

    it.each([
        ['not-started', 'Not started'],
        ['running', 'Running'],
        ['needs-person', 'Needs you'],
        ['waiting', 'Waiting'],
        ['done', 'Done'],
        ['failed', 'Failed'],
        ['stopped', 'Stopped'],
    ] as const)('labels %s as %s', (status, label) => {
        expect(statusLabel(status)).toBe(label);
    });

    /*
     | A live part's clock runs: it works, waits for a person, or waits on
     | something else. An ended part's clock has stopped. A part not started
     | has no clock yet, so it is neither.
     */
    it('splits the statuses into live, ended and not started', () => {
        expect(RUN_STATUSES.filter(isLive)).toEqual(['needs-person', 'waiting', 'running']);
        expect(RUN_STATUSES.filter(isEnded)).toEqual(['failed', 'stopped', 'done']);
        expect(isLive('not-started') || isEnded('not-started')).toBe(false);
    });

    /*
     | Colours come from theme.css's tokens through the Badge's variants, each
     | a background with its own -foreground text, so a status reads in light
     | and dark mode alike.
     */
    it.each([
        ['running', 'info'],
        ['needs-person', 'warning'],
        ['waiting', 'secondary'],
        ['done', 'success'],
        ['failed', 'destructive'],
        ['stopped', 'secondary'],
        ['not-started', 'outline'],
    ] as const)('colours %s with the %s badge', (status, variant) => {
        expect(statusBadgeVariant(status)).toBe(variant);
    });

    it.each([
        ['running', 'border-l-info'],
        ['needs-person', 'border-l-warning'],
        ['waiting', 'border-l-muted-foreground'],
        ['done', 'border-l-success'],
        ['failed', 'border-l-destructive'],
        ['stopped', 'border-l-muted-foreground'],
        ['not-started', 'border-l-border'],
    ] as const)('edges a %s card with %s', (status, accent) => {
        expect(statusAccentClass(status)).toBe(accent);
    });

    /*
     | Colour is never the only signal: each status has an icon of its own
     | as well as its label.
     */
    it('gives each status an icon of its own', () => {
        const icons = RUN_STATUSES.map(statusIcon);

        expect(new Set(icons).size).toBe(RUN_STATUSES.length);
    });
});

describe('RunStatusBadge', () => {
    it('shows the label beside an icon hidden from screen readers', () => {
        const { container } = render(<RunStatusBadge status="needs-person" />);

        const badge = container.querySelector('[data-slot="badge"]')!;

        expect(badge).toHaveTextContent(/^Needs you$/);
        expect(badge).toHaveAttribute('data-status', 'needs-person');
        expect(badge).toHaveClass('bg-warning', 'text-warning-foreground');
        expect(badge.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    });

    it('spins the running icon only when motion is welcome', () => {
        const { container } = render(<RunStatusBadge status="running" />);

        expect(container.querySelector('svg')).toHaveClass('motion-safe:animate-spin');
        expect(screen.getByText('Running')).toBeInTheDocument();
    });

    it('keeps a caller className', () => {
        const { container } = render(<RunStatusBadge status="done" className="ml-2" />);

        expect(container.querySelector('[data-slot="badge"]')).toHaveClass('ml-2', 'bg-success');
    });
});

/*
 | A status comes from a host's data, and a host may send one this library
 | does not know yet (`paused`), or a key of a plain object. Each draws a
 | neutral icon and its own name, cut at 40 characters, and ranks below
 | every status the library knows.
 */
describe('a status the library does not know', () => {
    const unknown = ['paused', '__proto__', 'constructor', 'hasOwnProperty', 'valueOf', 'toString'] as unknown as RunStatus[];

    it.each(unknown)('draws %s with a neutral icon and its own name', (status) => {
        render(<RunStatusBadge status={status} />);

        const badge = screen.getByText(status).closest('[data-slot="badge"]')!;

        expect(badge).toHaveAttribute('data-status', status);
        expect(badge.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
        expect(statusLabel(status)).toBe(status);
        expect(statusBadgeVariant(status)).toBe('outline');
        expect(statusAccentClass(status)).toBe('border-l-border');
        expect(typeof statusIcon(status)).toBe('object');
        expect(isLive(status)).toBe(false);
        expect(isEnded(status)).toBe(false);
    });

    it('cuts a long name at 40 characters', () => {
        const status = 'a-status-from-a-server-newer-than-this-library' as RunStatus;

        expect(statusLabel(status)).toBe('a-status-from-a-server-newer-than-this-…');
        expect(statusLabel(status)).toHaveLength(40);
    });

    it('ranks below every status it knows', () => {
        for (const status of unknown) {
            expect(mostUrgent([status, 'done'])).toBe('done');
            expect(mostUrgent(['not-started', status])).toBe('not-started');
        }

        expect(mostUrgent(unknown)).toBe('paused');
    });
});
