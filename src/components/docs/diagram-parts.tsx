import type { ReactNode } from 'react';

import { COLOURS } from '../../lib/docs/tokens';
import { cn } from '../../lib/utils';

/*
 * The pieces of the drawing-board diagrams, shared by a flow diagram and any
 * other flow figure a site draws: sharp nodes with hairline borders, gate
 * nodes in the accent colour, dashed command nodes, ink terminals, and
 * hairline connectors with small arrowheads. A loop is dashed indigo.
 */

export type NodeKind = 'agent' | 'gate' | 'command' | 'end';

/**
 * The stroke of a connector, and of a loop: each at 3:1 or more on the
 * figure's surface, a group's wash and white, as WCAG asks of a graphic
 * that carries meaning.
 */
export const DIAGRAM_LINE = COLOURS.muted;
export const DIAGRAM_LOOP = '#4f46e5';

/** The arrowheads a diagram's connectors end in; ids are made unique by `prefix`. */
export function ArrowMarkers({ prefix }: { prefix: string }) {
    return (
        <defs>
            {[
                [`${prefix}-arrow`, DIAGRAM_LINE],
                [`${prefix}-arrow-loop`, DIAGRAM_LOOP],
            ].map(([id, fill]) => (
                <marker
                    key={id}
                    id={id}
                    viewBox="0 0 8 8"
                    refX="7"
                    refY="4"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto"
                >
                    <path d="M0 0 L8 4 L0 8 z" fill={fill} />
                </marker>
            ))}
        </defs>
    );
}

/**
 * One connector: hairline, or dashed indigo for a loop. `drawn` (0 to 1),
 * when given, draws it in along its length; a loop fades in instead, as its
 * dashes would hide the stroke being drawn. The arrowhead shows once drawn.
 */
export function Connector({
    d,
    loop = false,
    prefix,
    drawn = 1,
}: {
    d: string;
    loop?: boolean;
    prefix: string;
    drawn?: number;
}) {
    const isDrawing = drawn < 1 && !loop;

    return (
        <path
            d={d}
            stroke={loop ? DIAGRAM_LOOP : DIAGRAM_LINE}
            strokeWidth="1"
            strokeDasharray={loop ? '3 3' : isDrawing ? '1 1' : undefined}
            pathLength={isDrawing ? 1 : undefined}
            strokeDashoffset={isDrawing ? 1 - drawn : undefined}
            opacity={loop && drawn < 1 ? drawn : undefined}
            markerEnd={
                drawn < 1
                    ? undefined
                    : `url(#${prefix}-arrow${loop ? '-loop' : ''})`
            }
        />
    );
}

/**
 * A connector's label: small mono, in brackets, on the figure's background,
 * centred on its point. The translate is an arbitrary property: Tailwind's
 * -translate-x-1/2 reads --tw-translate-y, which a shadow root never sets.
 */
export const edgeLabel =
    'absolute [translate:-50%_-50%] bg-docs-surface px-1 font-mono text-[10.5px] whitespace-nowrap text-docs-accent';

/** A node's box classes, by kind. */
export function nodeClasses(kind: NodeKind): string {
    return cn(
        // A border sets its own style and width: Tailwind's border reads --tw-border-style, which a shadow root never sets.
        'rounded-[2px] border-solid [border-width:1px] bg-white font-mono text-[11.5px]',
        kind === 'agent' && 'border-docs-ink/25 text-docs-ink',
        kind === 'gate' && 'border-docs-accent text-docs-accent',
        kind === 'command' &&
            'border-dashed border-docs-ink/50 bg-docs-surface text-docs-ink',
        kind === 'end' && 'border-docs-ink bg-docs-ink text-white',
    );
}

/** What a node shows before its label: a marker on a gate, a prompt on a command. */
export function NodeMark({ kind }: { kind: NodeKind }): ReactNode {
    if (kind === 'gate') {
        // A small solid square, the docs' status marker.
        return (
            <span
                aria-hidden="true"
                className="inline-block size-2 bg-docs-accent"
            />
        );
    }

    return kind === 'command' ? (
        <span className="text-slate-600">$</span>
    ) : null;
}
