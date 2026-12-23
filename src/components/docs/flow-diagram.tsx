import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

import { flowProblem, readFlow } from '../../lib/docs/flow-spec';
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
 * spec (see parseFlow) and played in when it comes into view. The drawing is
 * hidden from screen readers, which read the same flow as text: its stages,
 * each with its kind, and its routes.
 */

const WIDTH = 300;
const ROW = 74;
const NODE_W = 120;
const GAP = 12;
/** The narrowest a node gets in a crowded row: the canvas widens past WIDTH instead. */
const MIN_W = 24;

type Placed = FlowNode & { x: number; y: number; w: number; h: number };

/** Pushes a value onto the list a map keeps under a key. */
function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
    const list = map.get(key);

    if (list) {
        list.push(value);
    } else {
        map.set(key, [value]);
    }
}

/**
 * The routes drawn as loops at the right: those marked loop, those out of
 * end or into start, and each route back to a stage still open in a
 * depth-first walk along the routes from start, then from each stage no
 * route reaches. The walk follows the routes, so the order in which the spec
 * names its stages changes nothing.
 */
function loopsOf(spec: FlowSpec): Set<FlowEdge> {
    const loops = new Set<FlowEdge>();
    const outs = new Map<string, FlowEdge[]>();

    for (const edge of spec.edges) {
        if (edge.loop || edge.from === 'end' || edge.to === 'start') {
            loops.add(edge);
        } else {
            push(outs, edge.from, edge);
        }
    }

    const state = new Map<string, 'open' | 'done'>();
    // A walk with its own stack, so a long flow cannot overflow the call stack.
    const walk = (root: string) => {
        if (state.has(root)) {
            return;
        }

        const stack = [{ id: root, next: 0 }];
        state.set(root, 'open');

        while (stack.length > 0) {
            const top = stack[stack.length - 1]!;
            const edges = outs.get(top.id) ?? [];

            if (top.next >= edges.length) {
                state.set(top.id, 'done');
                stack.pop();
                continue;
            }

            const edge = edges[top.next++]!;
            const seen = state.get(edge.to);

            if (seen === 'open') {
                loops.add(edge);
            } else if (seen === undefined) {
                state.set(edge.to, 'open');
                stack.push({ id: edge.to, next: 0 });
            }
        }
    };
    const reached = new Set(spec.edges.filter((edge) => !loops.has(edge)).map((edge) => edge.to));

    walk('start');
    spec.nodes.filter((node) => !reached.has(node.id)).forEach((node) => walk(node.id));
    spec.nodes.forEach((node) => walk(node.id));

    return loops;
}

/**
 * Each stage's row: one below the lowest stage a route on comes from, start
 * at the top and end at the bottom; a branch on its parallel stage's row.
 * Found in the routes' topological order, so a stage named early but reached
 * late is drawn late.
 */
function ranksOf(spec: FlowSpec, loops: Set<FlowEdge>): Map<string, number> {
    // What each stage's row follows: a route on is one row down; a branch is on its stage's row.
    const froms = new Map<string, { from: string; step: number }[]>();
    const tos = new Map<string, string[]>();
    const follow = (from: string, to: string, step: number) => {
        push(froms, to, { from, step });
        push(tos, from, to);
    };

    const branches = new Set<string>();

    for (const node of spec.nodes) {
        if (node.parent !== undefined) {
            branches.add(node.id);
            follow(node.parent, node.id, 0);
        }
    }

    for (const edge of spec.edges) {
        if (!loops.has(edge) && edge.to !== 'end' && edge.from !== 'end' && !branches.has(edge.to)) {
            follow(edge.from, edge.to, 1);
        }
    }

    const rank = new Map<string, number>();
    const rankOf = (id: string) =>
        Math.max(0, ...(froms.get(id) ?? []).map(({ from, step }) => (rank.get(from) ?? 0) + step));
    const waiting = new Map(spec.nodes.map((node) => [node.id, froms.get(node.id)?.length ?? 0]));
    const ready = spec.nodes.filter((node) => node.id !== 'end' && waiting.get(node.id) === 0).map((node) => node.id);

    for (let n = 0; n < ready.length; n++) {
        const id = ready[n]!;

        rank.set(id, rankOf(id));

        for (const to of tos.get(id) ?? []) {
            const left = (waiting.get(to) ?? 0) - 1;

            waiting.set(to, left);

            if (left === 0) {
                ready.push(to);
            }
        }
    }

    // A circle the loops leave, as a branch that leads back to its own
    // stage by way of others: its stages go below what they follow.
    for (const node of spec.nodes) {
        if (node.id !== 'end' && !rank.has(node.id)) {
            rank.set(node.id, rankOf(node.id));
        }
    }

    if (spec.nodes.some((node) => node.id === 'end')) {
        rank.set('end', Math.max(-1, ...rank.values()) + 1);
    }

    return rank;
}

/**
 * Lays a flow out top to bottom by hand: each node a row below the nodes
 * that lead to it, start first and end last; the stages of a row in the
 * order the routes reach them, and the branches of a parallel stage side by
 * side. Loops (see loopsOf) go up at the right. A parallel stage takes no
 * row of its own: its branches share one row, and the stage is placed as
 * the box round them, so routes meet the box.
 */
function layout(spec: FlowSpec) {
    const byId = new Map(spec.nodes.map((node) => [node.id, node]));
    const parallels = new Set(spec.groups.filter((g) => g.parallel).map((g) => g.name));
    const loops = loopsOf(spec);
    const isBack = (edge: FlowEdge) => loops.has(edge);
    const rank = ranksOf(spec, loops);

    // A stage's place in its row: the first route on that reaches it, a
    // branch by its place in its stage; a stage no route reaches after them.
    const firstRoute = new Map<string, number>();

    spec.edges.forEach((edge, n) => {
        if (!loops.has(edge) && !firstRoute.has(edge.to)) {
            firstRoute.set(edge.to, n);
        }
    });

    const branchPlace = new Map<string, number>();

    for (const group of spec.groups) {
        if (group.parallel) {
            group.members.forEach((member, n) => branchPlace.set(member, n));
        }
    }

    const placeKey = (node: FlowNode, n: number): [number, number] =>
        node.parent !== undefined
            ? [firstRoute.get(node.parent) ?? spec.edges.length + n, branchPlace.get(node.id) ?? 0]
            : [firstRoute.get(node.id) ?? spec.edges.length + n, 0];
    const rows: string[][] = [];

    spec.nodes
        .map((node, n) => ({ node, key: placeKey(node, n) }))
        .filter(({ node }) => !parallels.has(node.id))
        .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1])
        .forEach(({ node }) => {
            (rows[rank.get(node.id) ?? 0] ??= []).push(node.id);
        });

    // The canvas widens for a row too crowded for WIDTH.
    const width = Math.max(
        WIDTH,
        ...rows.map((ids) => (ids ? ids.length * MIN_W + (ids.length - 1) * GAP : 0)),
    );

    // Room above a group's first row for its name, and below its last.
    const groupRows = spec.groups.map((g) => {
        const rs = g.members.map((m) => rank.get(m) ?? 0);

        return { ...g, top: Math.min(...rs), bottom: Math.max(...rs) };
    });
    const tops = new Set(groupRows.map((g) => g.top));
    const bottoms = new Set(groupRows.map((g) => g.bottom));
    const placed = new Map<string, Placed>();
    let y = 22;

    rows.forEach((ids, r) => {
        if (!ids) {
            return;
        }

        if (tops.has(r)) {
            y += 16;
        }

        const k = ids.length;
        const room = (width - (k - 1) * GAP) / k;
        const w = Math.min(NODE_W, room);
        const span = k * w + (k - 1) * GAP;

        ids.forEach((id, i) => {
            const n = byId.get(id)!;
            const h = n.note ? 46 : 36;
            // A long note, such as a command, widens its node to fit on one line.
            const fit = n.note ? Math.min(room, n.note.length * 6.2 + 16) : 0;

            placed.set(id, {
                ...n,
                w: n.terminal ? Math.min(84, w) : Math.max(w, fit),
                h,
                x: (width - span) / 2 + i * (w + GAP) + w / 2,
                y: y + (h - 36) / 2,
            });
        });

        const tallest = Math.max(...ids.map((id) => placed.get(id)?.h ?? 36));
        y += ROW + (tallest - 36);

        if (bottoms.has(r)) {
            y += 10;
        }
    });

    // A parallel stage is the box round its branches.
    for (const g of groupRows) {
        if (!g.parallel) {
            continue;
        }

        const box = groupBox(g.members.map((m) => placed.get(m)!));

        placed.set(g.name, {
            ...byId.get(g.name)!,
            x: (box.left + box.right) / 2,
            y: (box.top + box.bottom) / 2,
            w: box.right - box.left,
            h: box.bottom - box.top,
        });
    }

    // The stages each row holds, parallel stages too, for what a long route passes.
    const byRow: Placed[][] = [];

    for (const node of placed.values()) {
        (byRow[rank.get(node.id) ?? 0] ??= []).push(node);
    }

    /** The stages on the rows between two stages' rows: those a route between them might cross. */
    const between = (a: Placed, b: Placed): Placed[] => {
        const [high, low] = [rank.get(a.id) ?? 0, rank.get(b.id) ?? 0].sort((p, q) => p - q);

        return byRow.slice(high + 1, low).flatMap((row) => row ?? []);
    };
    // Top to bottom, as a reader takes them.
    const order = [...placed.values()]
        .filter((node) => !parallels.has(node.id))
        .sort((a, b) => a.y - b.y || a.x - b.x);
    const height = y - ROW + 24;

    return { placed, isBack, groupRows, height, width, between, order, parallels };
}

type Layout = ReturnType<typeof layout>;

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
    passed: Placed[],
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
    const blocked = passed.some(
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

/** Each route's path, in the spec's order. */
function flowPaths(spec: FlowSpec, laid: Layout, right: number): string[] {
    return spec.edges.map((edge) => {
        const a = laid.placed.get(edge.from)!;
        const b = laid.placed.get(edge.to)!;

        return flowPath(a, b, laid.isBack(edge), laid.between(a, b), right);
    });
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
function flowSchedule(spec: FlowSpec, laid: Layout) {
    const { placed, isBack } = laid;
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
    const outs = new Map<string, { edge: FlowEdge; i: number }[]>();

    spec.edges.forEach((edge, i) => push(outs, edge.from, { edge, i }));

    // The dot's way: from start, the first route on each time, each loop once.
    const route: number[] = [];
    const looped = new Set<number>();
    let at = 'start';

    while (at !== 'end' && route.length < 24) {
        const from = outs.get(at) ?? [];
        const loop = from.find(({ edge, i }) => isBack(edge) && !looped.has(i));
        const next = loop ?? from.find(({ edge }) => !isBack(edge));

        if (next === undefined) {
            break;
        }

        if (loop !== undefined) {
            looped.add(loop.i);
        }

        route.push(next.i);
        at = next.edge.to;
    }

    let drawn = nodesIn;

    for (const each of draw) {
        drawn = Math.max(drawn, each.start + each.length);
    }

    const dotStart = drawn + 120;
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

/** What a node is, for a screen reader, by kind: the colour and the mark say it to the eye. */
const KIND_WORDS = { gate: 'a gate', command: 'a command', agent: 'a stage' } as const;

/** A stage as a screen reader hears it: its name, its kind and its note. */
function stageText(node: FlowNode, parallel: boolean): string {
    const kind = parallel
        ? 'a parallel stage'
        : node.kind === 'end'
          ? node.id === 'start'
              ? 'where the flow begins'
              : 'where the flow ends'
          : KIND_WORDS[node.kind];

    return [node.id, kind, node.note].filter((part) => part !== undefined && part !== '').join(', ');
}

/**
 * The flow as text, for screen readers: the stages top to bottom, each with
 * its kind, then each route with its label, a loop said to go back. Drawn
 * once for each flow, not for each frame of the scroll-in.
 */
const FlowText = memo(function FlowText({ spec, laid }: { spec: FlowSpec; laid: Layout }) {
    return (
        <div className="sr-only">
            <ol aria-label="Stages">
                {laid.order.map((node) => (
                    <li key={node.id}>
                        {stageText(node, false)}
                        {node.parent !== undefined && `, a branch of ${node.parent}`}
                    </li>
                ))}
            </ol>
            {spec.groups.length > 0 && (
                <ul aria-label="Groups">
                    {spec.groups.map((g, n) => (
                        <li key={n}>
                            {g.parallel
                                ? `${stageText(laid.placed.get(g.name)!, true)}: ${g.members.join(', ')} run at the same time`
                                : `${g.name}: ${g.members.join(', ')}`}
                        </li>
                    ))}
                </ul>
            )}
            <ul aria-label="Routes">
                {spec.edges.map((edge, n) => (
                    <li key={n}>
                        {edge.from} {laid.isBack(edge) ? 'back to' : 'to'} {edge.to}
                        {edge.label ? `, ${edge.label}` : ''}
                        {laid.isBack(edge) ? ', a loop' : ''}
                    </li>
                ))}
            </ul>
        </div>
    );
});

/**
 * The flow itself: groups, arrows, labels and nodes, laid out by hand, with
 * the flow as text for screen readers. A flow that cannot be drawn (see
 * flowProblem) shows why.
 */
export function FlowCanvas({
    spec,
    time = END,
}: {
    spec: FlowSpec;
    /** The scroll-in's time (see useScrollIn); END draws the flow whole. */
    time?: number;
}) {
    const problem = useMemo(() => flowProblem(spec), [spec]);

    if (problem !== null) {
        return <FlowProblem problem={problem} />;
    }

    return <FlowDrawing spec={spec} time={time} />;
}

function FlowDrawing({ spec, time }: { spec: FlowSpec; time: number }) {
    const prefix = `flow-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`;
    const canvasRef = useRef<HTMLDivElement>(null);
    const room = useFigureRoom(canvasRef);
    // Laid out once for each flow, not for each frame of its scroll-in.
    const laid = useMemo(() => layout(spec), [spec]);
    const plan = useMemo(() => flowSchedule(spec, laid), [spec, laid]);
    const paths = useMemo(() => flowPaths(spec, laid, room.right - 2), [spec, laid, room.right]);
    const { placed, isBack, groupRows, height, width, parallels } = laid;
    const at = (id: string) => placed.get(id)!;
    const shown = (id: string) =>
        progress(time, plan.appear.get(id) ?? 0, APPEAR_MS);
    // Where the dot is, and the node it reached last with when.
    const dotStep =
        time === END ? -1 : Math.floor((time - plan.dotStart) / DOT_EDGE_MS);
    const dotIndex =
        dotStep >= 0 && dotStep < plan.route.length ? plan.route[dotStep] : undefined;
    const dot =
        dotIndex !== undefined
            ? along(
                  pathPoints(paths[dotIndex]!),
                  (time - plan.dotStart - dotStep * DOT_EDGE_MS) / DOT_EDGE_MS,
              )
            : undefined;
    /** Whether the dot reached this node in the last 450ms: a gate pulses, a command shimmers. */
    const isReached = (id: string) =>
        time !== END &&
        plan.route.some((edge, k) => {
            const arrived = plan.dotStart + (k + 1) * DOT_EDGE_MS;

            return (
                spec.edges[edge]!.to === id &&
                time >= arrived &&
                time < arrived + 450
            );
        });

    return (
        // A row too wide for the figure scrolls.
        <div className={width > WIDTH ? 'overflow-x-auto' : undefined}>
            <div
                ref={canvasRef}
                aria-hidden="true"
                className={cn('relative mx-auto', width > WIDTH ? 'min-w-max' : 'max-w-full')}
                style={{ width, height }}
            >
                {groupRows.map((g, n) => {
                    const { left, right, top, bottom } = groupBox(
                        g.members.map(at),
                    );

                    return (
                        <div
                            // A group and a parallel stage may share a name.
                            key={`${g.parallel ? 'parallel' : 'group'}-${n}`}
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
                    width={width}
                    height={height}
                    fill="none"
                >
                    <ArrowMarkers prefix={prefix} />
                    {spec.edges.map((e, i) => (
                        <Connector
                            key={i}
                            prefix={prefix}
                            loop={isBack(e)}
                            d={paths[i]!}
                            drawn={progress(
                                time,
                                plan.draw[i]!.start,
                                plan.draw[i]!.length,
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
                    const path = paths[i]!;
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
                                    plan.draw[i]!.start + plan.draw[i]!.length - 100,
                                    200,
                                ),
                            }}
                        >
                            [{e.label}]
                        </span>
                    );
                })}
                {[...placed.values()].map((n) => {
                    // A parallel stage is drawn as its box, with the groups.
                    if (parallels.has(n.id)) {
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
                                <span className="mt-0.5 text-[10px] text-slate-600">
                                    {n.note}
                                </span>
                            )}
                        </div>
                    );
                })}
            </div>
            <FlowText spec={spec} laid={laid} />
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
          /** A flow the host read or built itself, checked as a source is (see flowProblem). */
          spec: FlowSpec;
          source?: never;
      };

/**
 * A flow drawn as stages, gates and routes, played in when it comes into
 * view. A source that does not parse is shown as it is, as plain text, with
 * the line that does not fit; a spec that cannot be drawn says why.
 */
export function FlowDiagram({ source, spec }: FlowDiagramProps) {
    const reading = useMemo(() => {
        if (spec === undefined) {
            return readFlow(source ?? '');
        }

        const problem = flowProblem(spec);

        return problem === null ? { spec, problem: null } : { spec: null, problem };
    }, [source, spec]);

    if (reading.spec === null) {
        return spec === undefined ? (
            <FlowSource source={source ?? ''} problem={reading.problem} />
        ) : (
            <FlowProblem problem={reading.problem} />
        );
    }

    return <FlowFigure spec={reading.spec} />;
}

function FlowFigure({ spec }: { spec: FlowSpec }) {
    const ref = useRef<HTMLElement>(null);
    const duration = useMemo(() => flowSchedule(spec, layout(spec)).duration, [spec]);
    const { time, replay, canPlay } = useScrollIn(ref, duration);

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

/** Why a flow cannot be drawn, on the page where the flow would be. */
function FlowProblem({ problem, className }: { problem: string; className?: string }) {
    return (
        <p className={cn('not-prose font-mono text-[12.5px] text-rose-700', className ?? 'my-6')}>
            This flow cannot be drawn: {problem}.
        </p>
    );
}

/** A spec that does not parse, shown as it is in a plain code block, over why. */
function FlowSource({ source, problem }: { source: string; problem: string }) {
    return (
        <div className="not-prose my-6">
            <pre className="overflow-x-auto rounded-[2px] border border-docs-ink/15 bg-docs-terminal px-5 py-[18px] font-mono text-[13.5px] leading-[1.75] text-slate-200">
                <code>{source}</code>
            </pre>
            <FlowProblem problem={problem} className="mt-2" />
        </div>
    );
}
