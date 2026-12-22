import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

import { parseFlow } from '../../lib/docs/flow-spec';
import type { FlowEdge, FlowNode, FlowSpec } from '../../lib/docs/flow-spec';
import { END, progress, rise, useScrollIn } from '../../lib/docs/use-scroll-in';
import { cn } from '../../lib/utils';
import {
    ArrowMarkers,
    Connector,
    edgeLabel,
    NodeMark,
    nodeClasses,
} from './diagram-parts';
import { FigureFrame } from './figure-frame';

/*
 * A flow diagram: a flow's stages, gates and routes, drawn from its text
 * spec (see parseFlow) and played in when it comes into view.
 */

const WIDTH = 300;
const ROW = 74;
const NODE_W = 120;
const GAP = 12;

type Placed = FlowNode & { x: number; y: number; w: number; h: number };

/**
 * Lays a flow out top to bottom by hand: each node a row below the nodes
 * that lead to it, start first and end last; the targets of a branch side
 * by side. Back edges, and edges marked loop, are loops at the right. A
 * parallel stage takes no row of its own: its branches share one row, and
 * the stage is placed as the box round them, so routes meet the box.
 */
function layout(spec: FlowSpec) {
    const order = new Map(spec.nodes.map((n, i) => [n.id, i]));
    const parallels = new Set(
        spec.groups.filter((g) => g.parallel).map((g) => g.name),
    );
    const isBack = (e: FlowEdge) =>
        e.loop ||
        e.from === 'end' ||
        e.to === 'start' ||
        (e.to !== 'end' &&
            e.from !== 'start' &&
            (order.get(e.to) ?? 0) <= (order.get(e.from) ?? 0));
    const rank = new Map<string, number>();

    for (const n of spec.nodes) {
        if (n.id === 'end') {
            continue;
        }

        if (n.parent !== undefined) {
            rank.set(n.id, rank.get(n.parent) ?? 0);
            continue;
        }

        const from = spec.edges
            .filter((e) => e.to === n.id && !isBack(e) && rank.has(e.from))
            .map((e) => (rank.get(e.from) ?? 0) + 1);
        rank.set(n.id, n.id === 'start' ? 0 : Math.max(0, ...from));
    }

    if (order.has('end')) {
        rank.set('end', Math.max(0, ...rank.values()) + 1);
    }

    const rows: string[][] = [];

    for (const n of spec.nodes) {
        if (parallels.has(n.id)) {
            continue;
        }

        const r = rank.get(n.id) ?? 0;
        (rows[r] ??= []).push(n.id);
    }

    // Room above a group's first row for its name, and below its last.
    const groupRows = spec.groups.map((g) => {
        const rs = g.members.map((m) => rank.get(m) ?? 0);

        return { ...g, top: Math.min(...rs), bottom: Math.max(...rs) };
    });
    const placed = new Map<string, Placed>();
    let y = 22;

    rows.forEach((ids, r) => {
        if (!ids) {
            return;
        }

        if (groupRows.some((g) => g.top === r)) {
            y += 16;
        }

        const k = ids.length;
        const w = Math.min(NODE_W, (WIDTH - (k - 1) * GAP) / k);
        const span = k * w + (k - 1) * GAP;

        ids.forEach((id, i) => {
            const n = spec.nodes.find((each) => each.id === id) as FlowNode;
            const terminal = n.terminal;
            const h = n.note ? 46 : 36;
            // A long note, such as a command, widens its node to fit on one line.
            const fit = n.note
                ? Math.min(
                      (WIDTH - (k - 1) * GAP) / k,
                      n.note.length * 6.2 + 16,
                  )
                : 0;
            placed.set(id, {
                ...n,
                w: terminal ? Math.min(84, w) : Math.max(w, fit),
                h,
                x: (WIDTH - span) / 2 + i * (w + GAP) + w / 2,
                y: y + (h - 36) / 2,
            });
        });

        const tallest = Math.max(...ids.map((id) => placed.get(id)?.h ?? 36));
        y += ROW + (tallest - 36);

        if (groupRows.some((g) => g.bottom === r)) {
            y += 10;
        }
    });

    // A parallel stage is the box round its branches.
    for (const g of groupRows) {
        if (!g.parallel) {
            continue;
        }

        const box = groupBox(g.members.map((m) => placed.get(m) as Placed));
        const n = spec.nodes.find((each) => each.id === g.name) as FlowNode;
        placed.set(g.name, {
            ...n,
            x: (box.left + box.right) / 2,
            y: (box.top + box.bottom) / 2,
            w: box.right - box.left,
            h: box.bottom - box.top,
        });
    }

    const height = y - ROW + 24;

    return { placed, isBack, groupRows, height };
}

/** The box round a group's members, with room at the top for its name. */
function groupBox(members: Placed[]) {
    return {
        left: Math.min(...members.map((n) => n.x - n.w / 2)) - 12,
        right: Math.max(...members.map((n) => n.x + n.w / 2)) + 12,
        top: Math.min(...members.map((n) => n.y - n.h / 2)) - 26,
        bottom: Math.max(...members.map((n) => n.y + n.h / 2)) + 12,
    };
}

/**
 * Where a loop's line goes up: 35px right of its stages, or nearer, down to
 * 8px, when the figure's right limit is nearer, as for a wide parallel stage
 * on a phone.
 */
function loopSide(a: Placed, b: Placed, right = Infinity) {
    const edge = Math.max(a.x + a.w / 2, b.x + b.w / 2);

    return Math.min(edge + 35, Math.max(right, edge + 8));
}

function flowPath(
    a: Placed,
    b: Placed,
    back: boolean,
    nodes: Placed[],
    right = Infinity,
) {
    const aBottom = a.y + a.h / 2;
    const bTop = b.y - b.h / 2;

    if (back) {
        const side = loopSide(a, b, right);

        return `M${a.x + a.w / 2} ${a.y} H${side} V${b.y} H${b.x + b.w / 2 + 4}`;
    }

    // A long edge with a node in its way goes down the left side. A branch
    // is not in the way of a route into or out of its parallel stage.
    const blocked = nodes.some(
        (n) =>
            n.id !== a.id &&
            n.id !== b.id &&
            n.parent !== a.id &&
            n.parent !== b.id &&
            n.y > a.y &&
            n.y < b.y &&
            Math.abs(n.x - a.x) < n.w / 2 + 4,
    );

    if (blocked) {
        const side = Math.min(a.x - a.w / 2, b.x - b.w / 2) - 28;

        return `M${a.x - a.w / 2} ${a.y} H${side} V${b.y} H${b.x - b.w / 2 - 2}`;
    }

    if (Math.abs(a.x - b.x) < 1) {
        return `M${a.x} ${aBottom} V${bTop - 2}`;
    }

    const mid = (aBottom + bTop) / 2 - 8;

    return `M${a.x} ${aBottom} V${mid} H${b.x} V${bTop - 2}`;
}

/** The points of a path made of M, H and V steps. */
function pathPoints(d: string): { x: number; y: number }[] {
    const points: { x: number; y: number }[] = [];
    let x = 0;
    let y = 0;

    for (const [, command, a, b] of d.matchAll(
        /([MHV])\s*(-?[\d.]+)(?:\s+(-?[\d.]+))?/g,
    )) {
        if (command === 'M') {
            x = Number(a);
            y = Number(b);
        } else if (command === 'H') {
            x = Number(a);
        } else {
            y = Number(a);
        }

        points.push({ x, y });
    }

    return points;
}

/** The point `part` (0 to 1) of the way along a polyline. */
function along(points: { x: number; y: number }[], part: number) {
    const lengths = points
        .slice(1)
        .map((point, i) =>
            Math.hypot(point.x - points[i].x, point.y - points[i].y),
        );
    let left = lengths.reduce((sum, length) => sum + length, 0) * part;

    for (const [i, length] of lengths.entries()) {
        if (left <= length || i === lengths.length - 1) {
            const f = length === 0 ? 0 : Math.min(1, left / length);

            return {
                x: points[i].x + (points[i + 1].x - points[i].x) * f,
                y: points[i].y + (points[i + 1].y - points[i].y) * f,
            };
        }

        left -= length;
    }

    return points[0] ?? { x: 0, y: 0 };
}

const APPEAR_GAP = 60;
const APPEAR_MS = 250;
const DOT_EDGE_MS = 240;

/**
 * When each part of a flow plays in: nodes fade and rise in order, top to
 * bottom, 60ms apart; a route draws in as it reaches its target (a loop
 * fades in once every node is in); then a dot goes from start to end,
 * along each loop once. Gives back the plan and its whole length.
 */
function flowSchedule(spec: FlowSpec) {
    const { placed, isBack } = layout(spec);
    const order = [...placed.values()].sort((a, b) => a.y - b.y || a.x - b.x);
    const appear = new Map(order.map((node, i) => [node.id, i * APPEAR_GAP]));
    const nodesIn = (order.length - 1) * APPEAR_GAP + APPEAR_MS;
    const draw = spec.edges.map((edge) => {
        if (isBack(edge)) {
            return { start: nodesIn, length: 250 };
        }

        const start = (appear.get(edge.from) ?? 0) + 80;

        return {
            start,
            length: Math.max(150, (appear.get(edge.to) ?? 0) - start + 120),
        };
    });
    // The dot's way: from start, the first route on each time, each loop once.
    const route: number[] = [];
    const looped = new Set<number>();
    let at = 'start';

    while (at !== 'end' && route.length < 24) {
        const outs = spec.edges
            .map((edge, i) => ({ edge, i }))
            .filter(({ edge }) => edge.from === at);
        const loop = outs.find(({ edge, i }) => isBack(edge) && !looped.has(i));
        const next = loop ?? outs.find(({ edge }) => !isBack(edge));

        if (next === undefined) {
            break;
        }

        if (loop !== undefined) {
            looped.add(loop.i);
        }

        route.push(next.i);
        at = next.edge.to;
    }

    const dotStart =
        Math.max(nodesIn, ...draw.map((each) => each.start + each.length)) +
        120;
    const duration = dotStart + route.length * DOT_EDGE_MS + 200;

    return { appear, draw, route, dotStart, duration };
}

/** A route label's width, in px: 10.5px mono, its brackets and padding. */
const labelWidth = (label: string) => (label.length + 2) * 6.3 + 8;

/**
 * Where a canvas's figure leaves room, in the canvas's own px: from its
 * left limit to its right limit, inside the figure's border, as the figure
 * resizes. Unbounded before it is measured.
 */
function useFigureRoom(ref: { current: HTMLElement | null }) {
    const [room, setRoom] = useState({ left: -Infinity, right: Infinity });

    useEffect(() => {
        const canvas = ref.current;
        const figure = canvas?.closest('figure');

        if (!canvas || !figure) {
            return;
        }

        const measure = () => {
            const c = canvas.getBoundingClientRect();
            const f = figure.getBoundingClientRect();
            setRoom({ left: f.left + 4 - c.left, right: f.right - 4 - c.left });
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(figure);

        return () => observer.disconnect();
    }, [ref]);

    return room;
}

/**
 * Keeps a route label inside its figure: centred on its point when it fits;
 * wrapped to the room on both sides when that is wide enough; otherwise, for
 * a loop at the right (or a long route at the left), beside its line on the
 * inside, in the gap below the stage it goes back to.
 */
function placeLabel(
    label: string,
    at: { left: number; top: number },
    side: 'right' | 'left' | null,
    room: { left: number; right: number },
    below: number,
): CSSProperties {
    const width = labelWidth(label);
    const half = Math.min(at.left - room.left, room.right - at.left);

    if (width / 2 <= half) {
        return at;
    }

    if (half * 2 >= 70 || side === null) {
        return {
            ...at,
            maxWidth: Math.max(half * 2, 60),
            whiteSpace: 'normal',
            textAlign: 'center',
        };
    }

    return side === 'right'
        ? {
              left: at.left - 4,
              top: below,
              translate: '-100% -50%',
              maxWidth: at.left - 4 - room.left,
              whiteSpace: 'normal',
              textAlign: 'right',
          }
        : {
              left: at.left + 4,
              top: below,
              translate: '0 -50%',
              maxWidth: room.right - at.left - 4,
              whiteSpace: 'normal',
              textAlign: 'left',
          };
}

/** The flow itself: groups, arrows, labels and nodes, laid out by hand. */
export function FlowCanvas({
    spec,
    time = END,
}: {
    spec: FlowSpec;
    /** The scroll-in's time (see useScrollIn); END draws the flow whole. */
    time?: number;
}) {
    const prefix = `flow-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`;
    const canvasRef = useRef<HTMLDivElement>(null);
    const room = useFigureRoom(canvasRef);
    const { placed, isBack, groupRows, height } = layout(spec);
    const nodes = [...placed.values()];
    const at = (id: string) => placed.get(id) as Placed;
    const plan = flowSchedule(spec);
    const shown = (id: string) =>
        progress(time, plan.appear.get(id) ?? 0, APPEAR_MS);
    // Where the dot is, and the node it reached last with when.
    const dotStep =
        time === END ? -1 : Math.floor((time - plan.dotStart) / DOT_EDGE_MS);
    const dotEdge =
        dotStep >= 0 && dotStep < plan.route.length
            ? spec.edges[plan.route[dotStep]]
            : undefined;
    const dot = dotEdge
        ? along(
              pathPoints(
                  flowPath(
                      at(dotEdge.from),
                      at(dotEdge.to),
                      isBack(dotEdge),
                      nodes,
                      room.right - 2,
                  ),
              ),
              (time - plan.dotStart - dotStep * DOT_EDGE_MS) / DOT_EDGE_MS,
          )
        : undefined;
    /** Whether the dot reached this node in the last 450ms: a gate pulses, a command shimmers. */
    const isReached = (id: string) =>
        time !== END &&
        plan.route.some((edge, k) => {
            const arrived = plan.dotStart + (k + 1) * DOT_EDGE_MS;

            return (
                spec.edges[edge].to === id &&
                time >= arrived &&
                time < arrived + 450
            );
        });

    return (
        <div
            ref={canvasRef}
            className="relative mx-auto max-w-full"
            style={{ width: WIDTH, height }}
        >
            {groupRows.map((g) => {
                const { left, right, top, bottom } = groupBox(
                    g.members.map(at),
                );

                return (
                    <div
                        key={g.name}
                        className={cn(
                            'absolute rounded-[2px] border bg-white/50',
                            g.parallel
                                ? 'border-dashed border-docs-ink/35'
                                : 'border-docs-ink/15',
                        )}
                        style={{
                            left,
                            top,
                            width: right - left,
                            height: bottom - top,
                            opacity: Math.max(
                                ...(g.parallel
                                    ? [g.name, ...g.members]
                                    : g.members
                                ).map(shown),
                            ),
                        }}
                    >
                        <span className="absolute top-1.5 left-2 font-mono text-[10.5px] text-slate-500">
                            {g.parallel ? (
                                <>
                                    <span className="text-docs-ink">{g.name}</span>{' '}
                                    parallel
                                </>
                            ) : (
                                g.name
                            )}
                        </span>
                    </div>
                );
            })}
            <svg
                className="absolute inset-0 overflow-visible"
                width={WIDTH}
                height={height}
                fill="none"
                aria-hidden="true"
            >
                <ArrowMarkers prefix={prefix} />
                {spec.edges.map((e, i) => (
                    <Connector
                        key={i}
                        prefix={prefix}
                        loop={isBack(e)}
                        d={flowPath(
                            at(e.from),
                            at(e.to),
                            isBack(e),
                            nodes,
                            room.right - 2,
                        )}
                        drawn={progress(
                            time,
                            plan.draw[i].start,
                            plan.draw[i].length,
                        )}
                    />
                ))}
                {dot && <circle cx={dot.x} cy={dot.y} r="3.5" fill="#4f46e5" />}
            </svg>
            {spec.edges.map((e, i) => {
                if (!e.label) {
                    return null;
                }

                const a = at(e.from);
                const b = at(e.to);
                const path = flowPath(a, b, isBack(e), nodes, room.right - 2);
                // The gap below the higher end of a long line.
                const below = Math.min(a.y, b.y) + 18 + 15;
                let style: CSSProperties;

                if (isBack(e)) {
                    style = placeLabel(
                        e.label,
                        {
                            left: loopSide(a, b, room.right - 2),
                            top: (a.y + b.y) / 2,
                        },
                        'right',
                        room,
                        Math.min(a.y + a.h / 2, b.y + b.h / 2) + 15,
                    );
                } else if (path.startsWith(`M${a.x - a.w / 2} `)) {
                    style = placeLabel(
                        e.label,
                        {
                            left: Math.min(a.x - a.w / 2, b.x - b.w / 2) - 28,
                            top: a.y + ROW / 2,
                        },
                        'left',
                        room,
                        below,
                    );
                } else {
                    style = placeLabel(
                        e.label,
                        { left: b.x, top: b.y - b.h / 2 - 13 },
                        null,
                        room,
                        below,
                    );
                }

                return (
                    <span
                        key={i}
                        className={edgeLabel}
                        style={{
                            ...style,
                            opacity: progress(
                                time,
                                plan.draw[i].start + plan.draw[i].length - 100,
                                200,
                            ),
                        }}
                    >
                        [{e.label}]
                    </span>
                );
            })}
            {nodes.map((n) => {
                // A parallel stage is drawn as its box, with the groups.
                if (spec.groups.some((g) => g.parallel && g.name === n.id)) {
                    return null;
                }

                return (
                    <div
                        key={n.id}
                        className={cn(
                            'absolute flex flex-col items-center justify-center px-1 text-center leading-tight',
                            nodeClasses(n.kind),
                            'transition-[border-color,box-shadow,background-color] duration-300',
                            isReached(n.id) &&
                                n.kind === 'gate' &&
                                'border-[#f59e0b] shadow-[0_0_0_3px_rgba(245,158,11,0.25)]',
                            isReached(n.id) &&
                                n.kind === 'command' &&
                                'border-sky-400 bg-sky-50',
                        )}
                        style={{
                            left: n.x - n.w / 2,
                            top: n.y - n.h / 2,
                            width: n.w,
                            height: n.h,
                            ...rise(shown(n.id)),
                        }}
                    >
                        <span className="flex items-center gap-1.5">
                            <NodeMark kind={n.kind} />
                            {n.id}
                        </span>
                        {n.note && (
                            <span className="mt-0.5 text-[10px] text-slate-500">
                                {n.note}
                            </span>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

export type FlowDiagramProps =
    | {
          /** The flow's spec, as text: one statement a line (see parseFlow). */
          source: string;
          spec?: never;
      }
    | {
          /** A flow the host read or built itself. */
          spec: FlowSpec;
          source?: never;
      };

/**
 * A flow drawn as stages, gates and routes, played in when it comes into
 * view. A source that does not parse is shown as it is, as plain text.
 */
export function FlowDiagram({ source, spec }: FlowDiagramProps) {
    const flow = spec ?? parseFlow(source ?? '');

    if (flow === null) {
        return <FlowSource source={source ?? ''} />;
    }

    return <FlowFigure spec={flow} />;
}

function FlowFigure({ spec }: { spec: FlowSpec }) {
    const ref = useRef<HTMLElement>(null);
    const { time, replay, canPlay } = useScrollIn(
        ref,
        flowSchedule(spec).duration,
    );

    return (
        <FigureFrame
            caption={spec.caption}
            label="A flow diagram"
            figureRef={ref}
            onReplay={canPlay ? replay : undefined}
        >
            <FlowCanvas spec={spec} time={time} />
        </FigureFrame>
    );
}

/** A spec that does not parse, shown as it is in a plain code block. */
function FlowSource({ source }: { source: string }) {
    return (
        <pre className="not-prose my-6 overflow-x-auto rounded-[2px] border border-docs-ink/15 bg-docs-terminal px-5 py-[18px] font-mono text-[13.5px] leading-[1.75] text-slate-200">
            <code>{source}</code>
        </pre>
    );
}
