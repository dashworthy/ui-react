import { CornerDownRightIcon } from 'lucide-react';
import { memo } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { crewContext, crewTools } from '../../lib/runs/crew';
import { contextLevel, contextShare, formatTokens } from '../../lib/runs/format';
import { Isolated } from '../../lib/runs/isolated';
import { RunStatusBadge, statusAccentClass } from '../../lib/runs/status';
import { dataText, isolate, nodeName, plainText } from '../../lib/runs/text';
import type { RunContext, RunNode } from '../../lib/runs/types';
import { cn } from '../../lib/utils';
import { Badge } from '../badge';

/** A member not started or stopped is drawn muted, as is the line into it. */
export function isMutedMember(node: RunNode): boolean {
    return node.status === 'not-started' || node.status === 'stopped';
}

/** Tools named on a card's tray; the rest are counted. Its details name them all. */
export const TOOLS_ON_CARD = 3;

/**
 * A context bar's fill, by how full the context is: 3:1 or more against the
 * card it is drawn on, in light and dark, as is the bar's edge, which shows
 * how much is left (crew-contrast.test.tsx).
 */
const CONTEXT_FILL = {
    ok: 'bg-info-line',
    high: 'bg-warning-line',
    full: 'bg-destructive dark:bg-destructive-foreground',
} as const;

/** A card's shadow, Tailwind's shadow-xs written out, so it draws in a shadow root too. */
const CARD_SHADOW = '[box-shadow:0_1px_2px_0_rgb(0_0_0/0.05)]';

/**
 * A lit card's ring, inside its edge in the colour lit lines take: a layer
 * over the card and its tray, so the tray's own colour does not hide it, and
 * a box-shadow of its own, as ring-* draws nothing in a shadow root.
 */
const LIT_RING = '[box-shadow:inset_0_0_0_2px_var(--color-info-line)]';

/** A card's visit and attempt, or null on a first visit and attempt. */
export function visitText(node: RunNode): string | null {
    const ordinal = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 1);
    const visit = [
        ordinal(node.visit) > 1 ? `Visit ${ordinal(node.visit)}` : null,
        ordinal(node.attempt) > 1 ? `Attempt ${ordinal(node.attempt)}` : null,
    ].filter((part): part is string => part !== null);

    return visit.length > 0 ? visit.join(' · ') : null;
}

/** A context's tokens as a card writes them, `41k/200k`, and in words, `41k of 200k tokens`. */
export function contextWords(context: RunContext): { short: string; long: string } {
    const [used, limit] = [formatTokens(context.used), formatTokens(context.limit)];

    return { short: `${used}/${limit}`, long: `${used} of ${limit} tokens` };
}

/** A context bar: the share used, in a colour that warns at 80% and 95%, and its tokens. */
function ContextBar({ context, id }: { context: RunContext; id: string }) {
    const words = contextWords(context);
    const level = contextLevel(context);

    return (
        <>
            <div
                role="meter"
                aria-label="Context"
                aria-valuemin={0}
                aria-valuemax={context.limit}
                aria-valuenow={Math.min(context.used, context.limit)}
                aria-valuetext={words.long}
                data-level={level}
                className="h-2 flex-1 overflow-hidden rounded-full border border-solid border-muted-foreground"
            >
                <div data-part="context-fill" className={cn('h-full rounded-full', CONTEXT_FILL[level])} style={{ width: `${contextShare(context) * 100}%` }} />
            </div>
            <span id={id} className="shrink-0 text-xs tabular-nums text-muted-foreground">
                <span className="sr-only">Context: </span>
                <span aria-hidden="true">{words.short}</span>
                <span className="sr-only">{words.long}</span>
            </span>
        </>
    );
}

export type CrewCardProps = {
    node: RunNode;
    /** The name of the member that gave this one its last handoff (see `nodeName`), when it is in the crew. */
    giverName: string | null;
    /** Prefix of the ids the tree item's description points at (see `crewCardDescription`). */
    idBase: string;
    /** Lit for a while when it has just been handed work. */
    lit?: boolean;
    selected?: boolean;
    /** How many under it are not drawn: left out by the budget (`over`) or nested too deep (`nested`). */
    over?: number;
    nested?: number;
    onClick?: (event: MouseEvent<HTMLDivElement>) => void;
};

/**
 * The ids, under `idBase`, of what describes a card to a screen reader: its
 * caption, visit, activity, context, tools and handoff, those it shows.
 */
export function crewCardDescription(node: RunNode, giverName: string | null, idBase: string): string {
    const handoff = typeof node.handoff === 'object' && node.handoff !== null ? node.handoff : null;

    return [
        dataText(node.caption) !== '' ? 'caption' : null,
        visitText(node) !== null ? 'visit' : null,
        dataText(node.activity) !== '' ? 'activity' : null,
        crewContext(node.context) !== null ? 'context' : null,
        crewTools(node.tools).length > 0 ? 'tools' : null,
        handoff !== null && (dataText(handoff.text) !== '' || giverName !== null) ? 'handoff' : null,
        'more',
    ]
        .filter((part): part is string => part !== null)
        .map((part) => `${idBase}-${part}`)
        .join(' ');
}

/** A line of a card whose height is held whether it has words or not, so a value that comes or goes moves no card or line. */
function Line({ part, className, title, children }: { part: string; className?: string; title?: string; children?: ReactNode }) {
    return (
        <div data-part={part} title={title} className={cn('flex h-4 min-w-0 items-center gap-1.5 text-xs leading-4', className)}>
            {children}
        </div>
    );
}

/**
 * One member of a crew: its name, its caption (a model, a role), a visit or
 * attempt badge, its status, its activity and its context bar, and on the
 * tray under it, its tools and the last handoff it was given. Each line
 * keeps its height whether its value is there or not, so the cards of a row
 * stand alike and a value that comes, grows or goes never moves a card or a
 * line. Its time, cost, tokens and reason are in its details. Memoised: it
 * draws again when its member, or what it is told, changes, and never on a
 * tick.
 */
export const CrewCard = memo(function CrewCard({ node, giverName, idBase, lit = false, selected = false, over = 0, nested = 0, onClick }: CrewCardProps) {
    const name = nodeName(node);
    const caption = dataText(node.caption);
    const activity = dataText(node.activity);
    const visit = visitText(node);
    const context = crewContext(node.context);
    const tools = crewTools(node.tools);
    const toolsShown = tools.slice(0, TOOLS_ON_CARD);
    const handoff = typeof node.handoff === 'object' && node.handoff !== null ? node.handoff : null;
    const handoffText = handoff === null ? '' : dataText(handoff.text);
    const showsHandoff = handoff !== null && (handoffText !== '' || giverName !== null);
    const notes = [
        over > 0 ? `${over.toLocaleString('en-US')} more not drawn` : null,
        nested > 0 ? `${nested.toLocaleString('en-US')} more nested` : null,
    ].filter((note): note is string => note !== null);

    return (
        <div
            data-slot="crew-card"
            data-status={dataText(node.status)}
            data-lit={lit || undefined}
            onClick={onClick}
            className={cn(
                'relative w-60 shrink-0 overflow-hidden rounded-lg border border-l-4 border-solid bg-card text-left text-sm text-card-foreground @max-2xl:w-full @max-2xl:min-w-40',
                statusAccentClass(node.status),
                isMutedMember(node) ? 'border-dashed bg-muted/40' : CARD_SHADOW,
                onClick && 'cursor-pointer',
                selected && 'outline-solid [outline-width:2px] outline-primary',
            )}
        >
            <div className="flex flex-col gap-1.5 p-3">
                <div className="flex h-5 min-w-0 items-center gap-2">
                    <p data-part="name" className="min-w-0 flex-1 truncate font-medium" title={plainText(name)}>
                        <Isolated>{name}</Isolated>
                    </p>
                    {visit !== null ? (
                        <Badge id={`${idBase}-visit`} data-part="visit" variant="outline" className="border-solid">
                            {visit}
                        </Badge>
                    ) : null}
                </div>
                <Line part="caption" className="text-muted-foreground" title={caption ? plainText(caption) : undefined}>
                    {caption ? (
                        <span id={`${idBase}-caption`} className="truncate">
                            <Isolated>{caption}</Isolated>
                        </span>
                    ) : null}
                </Line>
                <div className="flex h-5 items-center">
                    <RunStatusBadge status={node.status} className="border-solid" />
                </div>
                <Line part="activity" className="text-muted-foreground" title={activity ? plainText(activity) : undefined}>
                    {activity ? (
                        <span id={`${idBase}-activity`} className="truncate">
                            <Isolated>{activity}</Isolated>
                        </span>
                    ) : null}
                </Line>
                <Line part="context">{context !== null ? <ContextBar context={context} id={`${idBase}-context`} /> : null}</Line>
            </div>
            <div data-part="tray" className="flex flex-col gap-1.5 border-t border-solid border-border bg-muted px-3 py-2">
                <Line part="tools" title={tools.length > 0 ? tools.map((tool) => isolate(plainText(tool))).join(', ') : undefined}>
                    {tools.length > 0 ? (
                        <ul id={`${idBase}-tools`} aria-label="Tools" className="flex min-w-0 items-center gap-1">
                            {toolsShown.map((tool, index) => (
                                <li
                                    // By place: two tools may share a name, and a key is never built from the host's text.
                                    key={index}
                                    className="max-w-24 truncate rounded-sm border border-solid border-border bg-card px-1.5 text-xs leading-4 text-foreground"
                                >
                                    <Isolated>{tool}</Isolated>
                                </li>
                            ))}
                            {tools.length > TOOLS_ON_CARD ? (
                                <li data-part="tools-more" aria-label={`${tools.length - TOOLS_ON_CARD} more`} className="shrink-0 text-xs text-foreground">
                                    +{tools.length - TOOLS_ON_CARD}
                                </li>
                            ) : null}
                        </ul>
                    ) : null}
                </Line>
                <Line
                    part="handoff"
                    title={
                        showsHandoff
                            ? [giverName, handoffText]
                                  .filter((part): part is string => Boolean(part))
                                  .map((part) => isolate(plainText(part)))
                                  .join(': ')
                            : undefined
                    }
                >
                    {showsHandoff ? (
                        <>
                            <CornerDownRightIcon aria-hidden="true" className="size-3 shrink-0 text-foreground" />
                            <span id={`${idBase}-handoff`} className="truncate text-foreground">
                                <span className="sr-only">{giverName !== null ? 'Last handoff, from ' : 'Last handoff: '}</span>
                                {giverName !== null ? (
                                    <span className="font-medium">
                                        <Isolated>{giverName}</Isolated>
                                        {handoffText ? ': ' : ''}
                                    </span>
                                ) : null}
                                {handoffText ? <Isolated>{handoffText}</Isolated> : null}
                            </span>
                        </>
                    ) : null}
                </Line>
                <p id={`${idBase}-more`} data-part="more" className={cn('text-xs leading-4 text-foreground', notes.length === 0 && 'hidden')}>
                    {notes.join(' · ')}
                </p>
            </div>
            {lit ? <span aria-hidden="true" data-part="lit" className={cn('pointer-events-none absolute inset-0 rounded-[inherit]', LIT_RING)} /> : null}
        </div>
    );
});
