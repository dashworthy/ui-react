import {
    CircleCheckIcon,
    CircleDashedIcon,
    CircleSlashIcon,
    CircleXIcon,
    HandIcon,
    HourglassIcon,
    LoaderCircleIcon,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Badge } from '../../components/badge';
import type { BadgeVariant } from '../../components/badge';
import { cn } from '../utils';
import type { RunStatus } from './types';

/**
 * The statuses, most urgent first: a person's turn, then a failure, then a
 * block on something else, then work under way, then the cancelled, the idle
 * and the finished, so every view ranks a status the same way. Time-split
 * ranks what time was spent on by its own kinds (see `TIME_SLICE_KINDS`).
 */
export const RUN_STATUSES: readonly RunStatus[] = [
    'needs-person',
    'failed',
    'waiting',
    'running',
    'stopped',
    'not-started',
    'done',
];

const LABELS: Record<RunStatus, string> = {
    'not-started': 'Not started',
    running: 'Running',
    'needs-person': 'Needs you',
    waiting: 'Waiting',
    done: 'Done',
    failed: 'Failed',
    stopped: 'Stopped',
};

const BADGES: Record<RunStatus, BadgeVariant> = {
    'not-started': 'outline',
    running: 'info',
    'needs-person': 'warning',
    waiting: 'secondary',
    done: 'success',
    failed: 'destructive',
    stopped: 'secondary',
};

/** Whole class names, so Tailwind finds them in this file. */
const ACCENTS: Record<RunStatus, string> = {
    'not-started': 'border-l-border',
    running: 'border-l-info',
    'needs-person': 'border-l-warning',
    waiting: 'border-l-muted-foreground',
    done: 'border-l-success',
    failed: 'border-l-destructive',
    stopped: 'border-l-muted-foreground',
};

const ICONS: Record<RunStatus, LucideIcon> = {
    'not-started': CircleDashedIcon,
    running: LoaderCircleIcon,
    'needs-person': HandIcon,
    waiting: HourglassIcon,
    done: CircleCheckIcon,
    failed: CircleXIcon,
    stopped: CircleSlashIcon,
};

/** The status as a person reads it: `Needs you` for `needs-person`. */
export function statusLabel(status: RunStatus): string {
    return LABELS[status];
}

/** True while the part's clock runs: it works, or waits for a person or on something else. */
export function isLive(status: RunStatus): boolean {
    return status === 'running' || status === 'needs-person' || status === 'waiting';
}

/** True once the part has finished, in success, failure or cancellation. */
export function isEnded(status: RunStatus): boolean {
    return status === 'done' || status === 'failed' || status === 'stopped';
}

/** The most urgent of `statuses` (see `RUN_STATUSES`), or null of none. */
export function mostUrgent(statuses: Iterable<RunStatus>): RunStatus | null {
    let shown: RunStatus | null = null;

    for (const status of statuses) {
        if (shown === null || RUN_STATUSES.indexOf(status) < RUN_STATUSES.indexOf(shown)) {
            shown = status;
        }
    }

    return shown;
}

/** The Badge variant a status is drawn in: theme.css's status tokens, each with its own text colour. */
export function statusBadgeVariant(status: RunStatus): BadgeVariant {
    return BADGES[status];
}

/** The left-edge colour of a card in this status. */
export function statusAccentClass(status: RunStatus): string {
    return ACCENTS[status];
}

/** The icon drawn beside a status's label. */
export function statusIcon(status: RunStatus): LucideIcon {
    return ICONS[status];
}

/** A status as a badge: its icon (hidden from screen readers) and its label, in its colour. */
export function RunStatusBadge({
    status,
    className,
}: {
    status: RunStatus;
    className?: string;
}) {
    const Icon = ICONS[status];

    return (
        <Badge variant={BADGES[status]} data-status={status} className={className}>
            <Icon
                aria-hidden="true"
                className={cn(status === 'running' && 'motion-safe:animate-spin')}
            />
            {LABELS[status]}
        </Badge>
    );
}
