import {
    CircleCheckIcon,
    CircleDashedIcon,
    CircleHelpIcon,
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
import { cutText, plainText } from './text';
import type { RunStatus } from './types';
import { Isolated } from './isolated';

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

/** How a status is drawn: its label, its Badge variant, its card's left edge and its icon. */
type StatusLook = {
    label: string;
    badge: BadgeVariant;
    /** Whole class names, so Tailwind finds them in this file. */
    accent: string;
    icon: LucideIcon;
    /** False for a status the library does not know, whose label is the data's. */
    known: boolean;
};

/*
 | A Map, not an object: a status comes from a host's data, and one named
 | `__proto__`, `constructor` or `hasOwnProperty` must find nothing, not a
 | key of Object's own.
 */
const LOOKS: ReadonlyMap<string, StatusLook> = new Map(
    (
        [
            ['not-started', 'Not started', 'outline', 'border-l-border', CircleDashedIcon],
            ['running', 'Running', 'info', 'border-l-info', LoaderCircleIcon],
            ['needs-person', 'Needs you', 'warning', 'border-l-warning', HandIcon],
            ['waiting', 'Waiting', 'secondary', 'border-l-muted-foreground', HourglassIcon],
            ['done', 'Done', 'success', 'border-l-success', CircleCheckIcon],
            ['failed', 'Failed', 'destructive', 'border-l-destructive', CircleXIcon],
            ['stopped', 'Stopped', 'secondary', 'border-l-muted-foreground', CircleSlashIcon],
        ] as const
    ).map(([status, label, badge, accent, icon]) => [status, { label, badge, accent, icon, known: true }]),
);

/** The most characters of a status's own name that its label shows, for a status the library does not know. */
const UNKNOWN_LABEL_LENGTH = 40;

/** Each status's place in `RUN_STATUSES`; one the library does not know comes after them all. */
const RANKS: ReadonlyMap<string, number> = new Map(RUN_STATUSES.map((status, rank) => [status, rank]));

/**
 * The one entry point for a status from the data. A status the library
 * knows has its own look; any other (a newer server's `paused`, or a key of
 * a plain object) is drawn plainly, with a neutral icon and the status's
 * own name as its label: cut at 40 characters, without bidirectional
 * controls, and isolated where it is shown.
 */
function lookOf(status: RunStatus): StatusLook {
    const known = LOOKS.get(status);

    if (known !== undefined) {
        return known;
    }

    return {
        label: cutText(plainText(String(status)), UNKNOWN_LABEL_LENGTH),
        badge: 'outline',
        accent: 'border-l-border',
        icon: CircleHelpIcon,
        known: false,
    };
}

/** True for a status the library knows, one of `RUN_STATUSES`. */
export function isKnownStatus(status: string): status is RunStatus {
    return LOOKS.has(status);
}

/** A status's place in `RUN_STATUSES`, most urgent first: one the library does not know ranks after them all. */
export function statusRank(status: RunStatus): number {
    return RANKS.get(status) ?? RUN_STATUSES.length;
}

/** The status as a person reads it: `Needs you` for `needs-person`, and its own name for one the library does not know. */
export function statusLabel(status: RunStatus): string {
    return lookOf(status).label;
}

/** True while the part's clock runs: it works, or waits for a person or on something else. */
export function isLive(status: RunStatus): boolean {
    return status === 'running' || status === 'needs-person' || status === 'waiting';
}

/** True once the part has finished, in success, failure or cancellation. */
export function isEnded(status: RunStatus): boolean {
    return status === 'done' || status === 'failed' || status === 'stopped';
}

/**
 * The most urgent of `statuses` (see `RUN_STATUSES`), the first of any
 * that rank alike, or null of none. A status the library does not know
 * ranks below every one it knows.
 */
export function mostUrgent(statuses: Iterable<RunStatus>): RunStatus | null {
    let shown: RunStatus | null = null;

    for (const status of statuses) {
        if (shown === null || statusRank(status) < statusRank(shown)) {
            shown = status;
        }
    }

    return shown;
}

/** The Badge variant a status is drawn in: theme.css's status tokens, each with its own text colour. */
export function statusBadgeVariant(status: RunStatus): BadgeVariant {
    return lookOf(status).badge;
}

/** The left-edge colour of a card in this status. */
export function statusAccentClass(status: RunStatus): string {
    return lookOf(status).accent;
}

/** The icon drawn beside a status's label: a neutral one for a status the library does not know. */
export function statusIcon(status: RunStatus): LucideIcon {
    return lookOf(status).icon;
}

/** A status as a badge: its icon (hidden from screen readers) and its label, in its colour. */
export function RunStatusBadge({
    status,
    className,
}: {
    status: RunStatus;
    className?: string;
}) {
    const { label, badge, icon: Icon, known } = lookOf(status);

    return (
        <Badge variant={badge} data-status={status} className={className}>
            <Icon
                aria-hidden="true"
                className={cn(status === 'running' && 'motion-safe:animate-spin')}
            />
            {known ? label : <Isolated>{label}</Isolated>}
        </Badge>
    );
}
