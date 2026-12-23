import { CornerDownRightIcon } from 'lucide-react';
import { createContext, useContext } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import {
    contextLevel,
    contextShare,
    formatClockRange,
    formatClockTime,
    formatDuration,
    formatTokens,
} from '../../lib/runs/format';
import { RunStatusBadge, statusAccentClass } from '../../lib/runs/status';
import { dataText, isolate, nodeName, plainText } from '../../lib/runs/text';
import { spanMs } from '../../lib/runs/time';
import type { RunSpan } from '../../lib/runs/time';
import { spanAt } from '../../lib/runs/tree';
import type { RunIndexEntry, SpanParts } from '../../lib/runs/tree';
import type { RunContext, RunNode } from '../../lib/runs/types';
import { cn } from '../../lib/utils';
import { Badge } from '../badge';
import { Isolated } from '../../lib/runs/isolated';

/**
 * Now, for the live times only: its own context, so a tick draws again the
 * times that run to now and no other part of a card. Null on a server, and
 * while the page hydrates, without the app's clock.
 */
export const RunTreeNowContext = createContext<number | null>(null);

/** A card not started or stopped is drawn muted, as is the connector into it. */
export function isMuted(node: RunNode): boolean {
    return node.status === 'not-started' || node.status === 'stopped';
}

const CONTEXT_FILL = {
    ok: 'bg-info',
    high: 'bg-warning',
    full: 'bg-destructive',
} as const;

/** Tools shown by name on a card; the rest are counted. */
const TOOLS_SHOWN = 3;

/**
 * A time's title: its start and end, dated when they fall on different
 * days in `timeZone`, the end of a live time being now.
 */
function timeTitle(span: RunSpan, whole: boolean, timeZone: string | undefined): string {
    const lead = whole ? 'Whole branch: from' : 'From';

    if (span.end === null) {
        return `${lead} ${formatClockTime(span.start, timeZone)}`;
    }

    const [start, end] = formatClockRange(span.start, span.end, timeZone);

    return span.live ? `${lead} ${start}, still going` : `${lead} ${start} to ${end}`;
}

function ContextMeter({ context }: { context: RunContext }) {
    const text = `${formatTokens(context.used)} of ${formatTokens(context.limit)} tokens`;

    return (
        <div data-part="context" className="mt-2 flex items-center gap-2">
            <div
                role="meter"
                aria-label="Context"
                aria-valuemin={0}
                aria-valuemax={context.limit}
                aria-valuenow={Math.min(Math.max(context.used, 0), context.limit)}
                aria-valuetext={text}
                className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
            >
                <div
                    className={cn('h-full rounded-full', CONTEXT_FILL[contextLevel(context)])}
                    style={{ width: `${contextShare(context) * 100}%` }}
                />
            </div>
            <span aria-hidden="true" className="text-xs tabular-nums text-muted-foreground">
                {formatTokens(context.used)}/{formatTokens(context.limit)}
            </span>
        </div>
    );
}

/**
 * True when a card shows a time: something in its subtree has started, and
 * its time either runs to now, while there is a now to run to, or has an
 * end.
 */
function showsTime(parts: SpanParts, hasNow: boolean): boolean {
    return parts.start !== null && (parts.live ? hasNow : parts.end !== null);
}

/** A card's visit and attempt badge, or null on a first visit and attempt. */
function visitText(node: RunNode): string | null {
    const visit = [
        (node.visit ?? 1) > 1 ? `Visit ${node.visit}` : null,
        (node.attempt ?? 1) > 1 ? `Attempt ${node.attempt}` : null,
    ].filter((part): part is string => part !== null);

    return visit.length > 0 ? visit.join(' · ') : null;
}

/**
 * The ids, under `idBase`, of the parts that describe a card: its caption,
 * visit and time when it shows them, and its details. `hasNow` is false
 * while there is no now (see `useNow`), when a live time is not shown.
 */
export function cardDescriptionIds(entry: RunIndexEntry, hasNow: boolean, idBase: string): string {
    return [
        dataText(entry.node.caption) !== '' ? 'caption' : null,
        visitText(entry.node) !== null ? 'visit' : null,
        showsTime(entry.span, hasNow) ? 'time' : null,
        'details',
    ]
        .filter((part): part is string => part !== null)
        .map((part) => `${idBase}-${part}`)
        .join(' ');
}

/** The time's own element: its length, and a title with its moments. */
function TimeText({ span, whole, idBase, timeZone }: { span: RunSpan; whole: boolean; idBase: string; timeZone?: string }) {
    const ms = spanMs(span);

    return ms === null ? null : (
        <span
            id={`${idBase}-time`}
            data-part="time"
            data-live={span.live || undefined}
            title={timeTitle(span, whole, timeZone)}
            className="text-xs tabular-nums text-muted-foreground"
        >
            {formatDuration(ms)}
        </span>
    );
}

/** A time that runs to now, drawn again on each tick; nothing while there is no now. */
function LiveTime({ parts, ...shown }: { parts: SpanParts; whole: boolean; idBase: string; timeZone?: string }) {
    const now = useContext(RunTreeNowContext);
    const span = now === null ? null : spanAt(parts, now);

    return span === null ? null : <TimeText span={span} {...shown} />;
}

export type RunTreeCardProps = {
    /** The card's node in the run's index: the node, and its whole subtree's time and totals. */
    entry: RunIndexEntry;
    /** The name of the node that gave this one its handoff (see `nodeName`), when it is in the tree. */
    giverName: string | null;
    /** Prefix of the ids the tree item's description points at. */
    idBase: string;
    formatCost: (amount: number) => string;
    /** The zone a time's title is written in; the viewer's own when undefined. */
    timeZone?: string;
    /** The status, drawn by the tree: a badge, or a button opening the reason. */
    status?: ReactNode;
    /** Lit for a while when it has just been handed work. */
    lit?: boolean;
    onClick?: (event: MouseEvent<HTMLDivElement>) => void;
    className?: string;
    children?: ReactNode;
};

/**
 * A card's shadow, Tailwind's shadow-xs written out, so it draws in a
 * shadow root too, where the utility's variables are not registered. A
 * muted card has none, and a lit one its ring (`LIT_RING`) in its place.
 */
const CARD_SHADOW = '[box-shadow:0_1px_2px_0_rgb(0_0_0/0.05)]';

/** A lit card's ring, inside its edge in the colour lit lines take: a box-shadow of its own, as inset-ring-* draws nothing in a shadow root. */
const LIT_RING = '[box-shadow:inset_0_0_0_2px_var(--color-info-line)]';

/**
 * One node of a run tree: its name and caption, a visit or attempt badge,
 * its status and time (its whole branch's for a node with children), and,
 * when the node has them, its activity, its last handoff, its cost and
 * tokens, its context and its tools.
 */
export function RunTreeCard({
    entry,
    giverName,
    idBase,
    formatCost,
    timeZone,
    status,
    lit = false,
    onClick,
    className,
    children,
}: RunTreeCardProps) {
    const { node, totals } = entry;
    /* Text from the data, as text whatever the host sent (see `dataText`): a card with no name shows its id. */
    const name = nodeName(node);
    const caption = dataText(node.caption);
    const activity = dataText(node.activity);
    /* A card with children shows its whole branch's time and totals; a leaf's are its own. */
    const whole = entry.children.length > 0;
    const usage = [
        totals.cost !== null ? formatCost(totals.cost) : null,
        totals.tokens !== null ? `${formatTokens(totals.tokens)} tokens` : null,
    ].filter((part): part is string => part !== null);
    const visit = visitText(node);
    const tools = Array.isArray(node.tools) ? node.tools.map(dataText).filter((tool) => tool !== '') : [];
    const toolsShown = tools.slice(0, TOOLS_SHOWN);
    const handoff = node.handoff;
    const handoffText = dataText(handoff?.text) || null;
    const fixedSpan = entry.span.live ? null : spanAt(entry.span, 0);

    return (
        <div
            data-slot="run-tree-card"
            data-status={node.status}
            data-lit={lit || undefined}
            onClick={onClick}
            className={cn(
                'relative w-60 shrink-0 rounded-lg border border-l-4 border-solid bg-card p-3 text-left text-sm text-card-foreground transition-[box-shadow,border-color]',
                statusAccentClass(node.status),
                isMuted(node) ? 'border-dashed bg-muted/40 shadow-none' : !lit && CARD_SHADOW,
                lit && LIT_RING,
                className,
            )}
        >
            <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                    <p className="truncate font-medium" title={plainText(name)}>
                        <Isolated>{name}</Isolated>
                    </p>
                    {caption ? (
                        <p id={`${idBase}-caption`} className="truncate text-xs text-muted-foreground">
                            <Isolated>{caption}</Isolated>
                        </p>
                    ) : null}
                </div>
                {visit !== null ? (
                    <Badge id={`${idBase}-visit`} data-part="visit" variant="outline">
                        {visit}
                    </Badge>
                ) : null}
            </div>

            <div className="mt-2 flex items-center justify-between gap-2">
                {status ?? <RunStatusBadge status={node.status} />}
                {entry.span.live ? (
                    <LiveTime parts={entry.span} whole={whole} idBase={idBase} timeZone={timeZone} />
                ) : fixedSpan !== null ? (
                    <TimeText span={fixedSpan} whole={whole} idBase={idBase} timeZone={timeZone} />
                ) : null}
            </div>

            <div id={`${idBase}-details`}>
                {activity ? (
                    <p data-part="activity" title={plainText(activity)} className="mt-2 truncate text-xs text-muted-foreground">
                        <Isolated>{activity}</Isolated>
                    </p>
                ) : null}

                {handoff && (handoffText || giverName) ? (
                    <p
                        data-part="handoff"
                        title={[giverName, handoffText]
                            .filter((part): part is string => Boolean(part))
                            .map((part) => isolate(plainText(part)))
                            .join(': ')}
                        className="mt-1 flex min-w-0 items-center gap-1 text-xs text-muted-foreground"
                    >
                        <CornerDownRightIcon aria-hidden="true" className="size-3 shrink-0" />
                        <span className="truncate">
                            <span className="sr-only">{giverName ? 'Handoff from ' : 'Handoff: '}</span>
                            {giverName ? (
                                <span className="font-medium text-foreground">
                                    <Isolated>{giverName}</Isolated>
                                    {handoffText ? ': ' : ''}
                                </span>
                            ) : null}
                            {handoffText ? <Isolated>{handoffText}</Isolated> : null}
                        </span>
                    </p>
                ) : null}

                {usage.length > 0 ? (
                    <p
                        data-part="usage"
                        title={whole ? 'Whole branch' : undefined}
                        className="mt-2 text-xs tabular-nums text-muted-foreground"
                    >
                        {usage.join(' · ')}
                    </p>
                ) : null}

                {node.context ? <ContextMeter context={node.context} /> : null}

                {tools.length > 0 ? (
                    <ul
                        data-part="tools"
                        aria-label="Tools"
                        title={tools.map((tool) => isolate(plainText(tool))).join(', ')}
                        className="mt-2 flex flex-wrap gap-1"
                    >
                        {toolsShown.map((tool, index) => (
                            <li
                                key={`${tool}-${index}`}
                                className="max-w-full truncate rounded-sm bg-secondary px-1.5 py-0.5 text-xs text-secondary-foreground"
                            >
                                <Isolated>{tool}</Isolated>
                            </li>
                        ))}
                        {tools.length > TOOLS_SHOWN ? (
                            <li
                                aria-label={`${tools.length - TOOLS_SHOWN} more`}
                                className="rounded-sm px-1 py-0.5 text-xs text-muted-foreground"
                            >
                                +{tools.length - TOOLS_SHOWN}
                            </li>
                        ) : null}
                    </ul>
                ) : null}
            </div>

            {children}
        </div>
    );
}
