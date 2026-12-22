import { CornerDownRightIcon } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { contextLevel, contextShare, formatClockTime, formatDuration, formatTokens } from '../../lib/runs/format';
import { RunStatusBadge, statusAccentClass } from '../../lib/runs/status';
import { spanMs, spanOf } from '../../lib/runs/time';
import type { RunSpan } from '../../lib/runs/time';
import { rollUpSpan, rollUpTotals } from '../../lib/runs/tree';
import type { RunContext, RunNode } from '../../lib/runs/types';
import { cn } from '../../lib/utils';
import { Badge } from '../badge';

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

function timeTitle(span: RunSpan, whole: boolean, timeZone: string | undefined): string {
    const from = `${whole ? 'Whole branch: from' : 'From'} ${formatClockTime(span.start, timeZone)}`;

    if (span.live) {
        return `${from}, still going`;
    }

    return span.end === null ? from : `${from} to ${formatClockTime(span.end, timeZone)}`;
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

/** A card's time: its whole branch's for a node with children, else its own. */
function timeOf(node: RunNode, now: number): { whole: boolean; span: RunSpan | null; ms: number | null } {
    const whole = (node.children?.length ?? 0) > 0;
    const span = whole ? rollUpSpan(node, now) : spanOf(node, now);

    return { whole, span, ms: spanMs(span) };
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
 * visit and time when it shows them, and its details.
 */
export function cardDescriptionIds(node: RunNode, now: number, idBase: string): string {
    return [
        node.caption ? 'caption' : null,
        visitText(node) !== null ? 'visit' : null,
        timeOf(node, now).ms !== null ? 'time' : null,
        'details',
    ]
        .filter((part): part is string => part !== null)
        .map((part) => `${idBase}-${part}`)
        .join(' ');
}

export type RunTreeCardProps = {
    node: RunNode;
    now: number;
    /** The name of the node that gave this one its handoff, when it is in the tree. */
    giverName: string | null;
    /** Prefix of the ids the tree item's description points at. */
    idBase: string;
    formatCost: (amount: number) => string;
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
 * One node of a run tree: its name and caption, a visit or attempt badge,
 * its status and time (its whole branch's for a node with children), and,
 * when the node has them, its activity, its last handoff, its cost and
 * tokens, its context and its tools.
 */
export function RunTreeCard({
    node,
    now,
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
    const { whole, span, ms } = timeOf(node, now);
    /* A leaf's totals are its own, with a cost or count that is not a finite number left out. */
    const totals = rollUpTotals(node);
    const usage = [
        totals.cost !== null ? formatCost(totals.cost) : null,
        totals.tokens !== null ? `${formatTokens(totals.tokens)} tokens` : null,
    ].filter((part): part is string => part !== null);
    const visit = visitText(node);
    const tools = node.tools ?? [];
    const toolsShown = tools.slice(0, TOOLS_SHOWN);
    const handoff = node.handoff;
    const handoffText = handoff?.text ?? null;

    return (
        <div
            data-slot="run-tree-card"
            data-status={node.status}
            data-lit={lit || undefined}
            onClick={onClick}
            className={cn(
                'relative w-60 shrink-0 rounded-lg border border-l-4 bg-card p-3 text-left text-sm text-card-foreground shadow-xs transition-[box-shadow,border-color]',
                statusAccentClass(node.status),
                isMuted(node) && 'border-dashed bg-muted/40 shadow-none',
                className,
                lit && 'ring-2 ring-info',
            )}
        >
            <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                    <p className="truncate font-medium" title={node.name}>
                        {node.name}
                    </p>
                    {node.caption ? (
                        <p id={`${idBase}-caption`} className="truncate text-xs text-muted-foreground">
                            {node.caption}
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
                {span !== null && ms !== null ? (
                    <span
                        id={`${idBase}-time`}
                        data-part="time"
                        data-live={span.live || undefined}
                        title={timeTitle(span, whole, timeZone)}
                        className="text-xs tabular-nums text-muted-foreground"
                    >
                        {formatDuration(ms)}
                    </span>
                ) : null}
            </div>

            <div id={`${idBase}-details`}>
                {node.activity ? (
                    <p data-part="activity" title={node.activity} className="mt-2 truncate text-xs text-muted-foreground">
                        {node.activity}
                    </p>
                ) : null}

                {handoff && (handoffText || giverName) ? (
                    <p
                        data-part="handoff"
                        title={[giverName, handoffText].filter(Boolean).join(': ')}
                        className="mt-1 flex min-w-0 items-center gap-1 text-xs text-muted-foreground"
                    >
                        <CornerDownRightIcon aria-hidden="true" className="size-3 shrink-0" />
                        <span className="truncate">
                            <span className="sr-only">{giverName ? 'Handoff from ' : 'Handoff: '}</span>
                            {giverName ? (
                                <span className="font-medium text-foreground">
                                    {giverName}
                                    {handoffText ? ': ' : ''}
                                </span>
                            ) : null}
                            {handoffText}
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
                    <ul data-part="tools" aria-label="Tools" title={tools.join(', ')} className="mt-2 flex flex-wrap gap-1">
                        {toolsShown.map((tool, index) => (
                            <li
                                key={`${tool}-${index}`}
                                className="max-w-full truncate rounded-sm bg-secondary px-1.5 py-0.5 text-xs text-secondary-foreground"
                            >
                                {tool}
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
