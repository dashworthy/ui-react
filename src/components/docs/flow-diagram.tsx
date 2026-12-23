import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

import { flowProblem, readFlow } from '../../lib/docs/flow-spec';
import type { FlowEdge, FlowNode, FlowSpec } from '../../lib/docs/flow-spec';
import { END, LONGEST_PLAY_MS, progress, rise, useScrollIn } from '../../lib/docs/use-scroll-in';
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

/**
 * Each route's path, in the spec's order, inside `room`. With `besideLabels`,
 * a loop with a label goes up far enough in from the room's right limit to
 * leave its label room beside it, as in a figure where the drawing moves
 * left to make that room.
 */
function flowPaths(spec: FlowSpec, laid: Layout, room: Room, besideLabels = false): string[] {
    return spec.edges.map((edge) => {
        const a = laid.placed.get(edge.from)!;
        const b = laid.placed.get(edge.to)!;
        const back = laid.isBack(edge);
        const right =
            besideLabels && back && edge.label
                ? room.right - BESIDE - labelWidth(edge.label) - 0.5
                : room.right - 2;

        return flowPath(a, b, back, laid.between(a, b), right);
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

/** The width of a label drawn as these lines, brackets in them. */
const linesWidth = (lines: readonly string[]) => Math.max(...lines.map((line) => line.length)) * 6.3 + 8;

/** A label as two lines, split at the space nearest its middle; null for a label of one word. */
function twoLines(label: string): [string, string] | null {
    const text = `[${label}]`;
    let at = -1;

    for (let i = text.indexOf(' '); i !== -1; i = text.indexOf(' ', i + 1)) {
        if (at === -1 || Math.max(i, text.length - i - 1) < Math.max(at, text.length - at - 1)) {
            at = i;
        }
    }

    return at === -1 ? null : [text.slice(0, at), text.slice(at + 1)];
}

/** Where a figure leaves room, in the canvas's px: from its left limit to its right. */
type Room = { left: number; right: number };

/** The room of a canvas with no figure round it, or not yet measured. */
const UNBOUNDED: Room = { left: -Infinity, right: Infinity };

/** Where a route's label goes, and its lines: one, or two where it is placed over its arrow in a narrow figure. */
type LabelPlace = { style: CSSProperties; lines: string[] };

/**
 * Where the figure round a canvas leaves room, in px from the left of the
 * box that holds the canvas (the figure's inside, less its padding): from
 * 4px inside the figure's border on the left to 4px inside it on the right,
 * with that box's width, as the figure resizes. Unbounded before it is
 * measured, and with no figure round it.
 */
function useFigureRoom(ref: { current: HTMLElement | null }): Room & { width: number } {
    const [room, setRoom] = useState({ ...UNBOUNDED, width: Number.NaN });

    useEffect(() => {
        const box = ref.current;
        const figure = box?.closest('figure');

        if (!box || !figure) {
            return;
        }

        const measure = () => {
            const b = box.getBoundingClientRect();
            const f = figure.getBoundingClientRect();
            const next = { left: f.left + 4 - b.left, right: f.right - 4 - b.left, width: b.width };

            setRoom((now) =>
                now.left === next.left && now.right === next.right && now.width === next.width ? now : next,
            );
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(figure);

        return () => observer.disconnect();
    }, [ref]);

    return room;
}

/**
 * How a flow sits in its figure: its canvas's offset from the left of the
 * box that holds it (once measured), whether that box scrolls, and the
 * canvas's width, routes and labels.
 */
type Fit = {
    measured: boolean;
    offset: number;
    scroll: boolean;
    width: number;
    paths: string[];
    labels: (LabelPlace | null)[];
};

/**
 * Fits a flow to the room its figure leaves, so that every label keeps
 * CLEAR round it. Centred, as in a wide figure, where the labels are clear
 * there; else the drawing moves left, as little as it needs, for a loop's
 * label to go beside it on one line; else a loop's label may go over its
 * arrow on two lines. A drawing wider than the figure, or whose labels find
 * no clear place in it, scrolls, its labels placed as in a wide figure. The
 * drawing keeps 8px inside the figure's border, and its labels 4px.
 */
function fitFlow(spec: FlowSpec, laid: Layout, room: Room & { width: number }): Fit {
    const free = flowPaths(spec, laid, UNBOUNDED);

    if (!Number.isFinite(room.left) || !Number.isFinite(room.right)) {
        return {
            measured: false,
            offset: 0,
            scroll: laid.width > WIDTH,
            width: laid.width,
            paths: free,
            labels: labelPlaces(spec, laid, free, UNBOUNDED).places,
        };
    }

    // The drawing's extent, but for the loops, which go up as near as the room needs.
    const boxes = [
        ...[...laid.placed.values()].map((n) => ({ left: n.x - n.w / 2, right: n.x + n.w / 2 })),
        ...laid.groupRows.map((g) => groupBox(g.members.map((m) => laid.placed.get(m)!))),
    ];
    const left = Math.min(...boxes.map((box) => box.left), ...free.flatMap(pathPoints).map((point) => point.x));
    const right = Math.max(...boxes.map((box) => box.right));
    const lowest = room.left + 4 - left;
    const highest = room.right - 4 - right;

    if (lowest <= highest) {
        const start = Math.min(Math.max((room.width - laid.width) / 2, lowest), highest);
        // Left a pixel at a time, or in as many steps as keep a large flow quick, and as far as the drawing may go.
        const step = Math.max(1, (start - lowest) / 32);
        const moved: number[] = [];

        for (let offset = start - step; offset > lowest; offset -= step) {
            moved.push(offset);
        }

        if (start > lowest) {
            moved.push(lowest);
        }

        const attempt = (offset: number, beside: boolean, twoLine: boolean): Fit | null => {
            const shifted = { left: room.left - offset, right: room.right - offset };
            const paths = flowPaths(spec, laid, shifted, beside);

            if (paths.some((d) => pathPoints(d).some((point) => point.x > shifted.right))) {
                return null;
            }

            const placed = labelPlaces(spec, laid, paths, shifted, twoLine);

            return placed.clear
                ? { measured: true, offset, scroll: false, width: laid.width, paths, labels: placed.places }
                : null;
        };
        const tries: [number, boolean, boolean][] = [
            [start, false, false],
            ...moved.map((offset): [number, boolean, boolean] => [offset, true, false]),
            [start, false, true],
            ...moved.map((offset): [number, boolean, boolean] => [offset, false, true]),
        ];

        for (const [offset, beside, twoLine] of tries) {
            const fit = attempt(offset, beside, twoLine);

            if (fit) {
                return fit;
            }
        }
    }

    // It scrolls: the drawing 4px in from the scrolling box's left, its labels free on the right.
    const offset = 4 - left;
    const scrolled = { left: -offset, right: Infinity };
    const paths = flowPaths(spec, laid, scrolled);
    const placed = labelPlaces(spec, laid, paths, scrolled);
    const reach = Math.max(right, ...paths.flatMap(pathPoints).map((point) => point.x), placed.right) + 4;

    return { measured: true, offset, scroll: true, width: Math.max(laid.width, reach), paths, labels: placed.places };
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
    room: Room,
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

/** A route label's height, in px: one line of 10.5px mono at the canvas's 1.5 leading, which it sets whatever the page's is. */
const LABEL_H = 16;
/**
 * The clear space round a route label, in px: from the stages, group
 * borders and names, arrowheads, other routes and other labels, so that it
 * reads as its own route's and is not taken for part of what it is near.
 */
const CLEAR = 6;
/** How far beside its line a label sits, when not on it: clear of the line's arrowhead, 3px each side. */
const BESIDE = CLEAR + 3;

type Point = { x: number; y: number };
type Box = { left: number; top: number; right: number; bottom: number };

/** How far apart two boxes are, in px: below 0 where they overlap. */
function apart(a: Box, b: Box): number {
    return Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);
}

/** The box two points span: a line's, when they share an x or a y. */
function spanOf(p: Point, q: Point): Box {
    return {
        left: Math.min(p.x, q.x),
        right: Math.max(p.x, q.x),
        top: Math.min(p.y, q.y),
        bottom: Math.max(p.y, q.y),
    };
}

/**
 * What route labels keep clear of: each stage, each group's border and
 * name, each arrowhead; and each route's line, by route, as a label sits
 * on its own.
 */
function labelObstacles(laid: Layout, routes: Point[][]) {
    const fixed: Box[] = [];

    for (const n of laid.placed.values()) {
        if (!laid.parallels.has(n.id)) {
            fixed.push(spanOf({ x: n.x - n.w / 2, y: n.y - n.h / 2 }, { x: n.x + n.w / 2, y: n.y + n.h / 2 }));
        }
    }

    for (const g of laid.groupRows) {
        const { left, right, top, bottom } = groupBox(g.members.map((m) => laid.placed.get(m)!));
        const name = (g.parallel ? `${g.name} parallel` : g.name).length * 6.3;

        fixed.push(
            { left, right: left, top, bottom },
            { left: right, right, top, bottom },
            { left, right, top, bottom: top },
            { left, right, top: bottom, bottom },
            // Its name, 8px in from its border and 6px down.
            { left: left + 9, right: left + 9 + name, top: top + 7, bottom: top + 7 + LABEL_H },
        );
    }

    for (const route of routes) {
        const [from, to] = route.slice(-2) as [Point, Point];
        const dx = Math.sign(to.x - from.x);
        const dy = Math.sign(to.y - from.y);
        const across = { x: 3 * Math.abs(dy), y: 3 * Math.abs(dx) };

        // An arrowhead: 6px long, its tip 0.75px past its line's end, 6px across.
        fixed.push(
            spanOf(
                { x: to.x - 5.25 * dx - across.x, y: to.y - 5.25 * dy - across.y },
                { x: to.x + 0.75 * dx + across.x, y: to.y + 0.75 * dy + across.y },
            ),
        );
    }

    return { fixed, lines: routes.map((route) => route.slice(1).map((p, k) => spanOf(route[k]!, p))) };
}

/**
 * Where each route's label goes, so that it keeps CLEAR round it. A route
 * down is labelled on its last line down, clear of its arrowhead, or else
 * beside it; a loop or a long route at the side beside its line on the
 * outside, or else on it, or else on the inside, or else over its arrow into
 * the stage it goes to (on two lines, with `twoLine`, where one is too wide).
 * Each tries the middle of its line first, then a pixel at a time out from
 * it; failing all, it takes the clearest place, and in a figure too narrow
 * for any, it wraps (see placeLabel). Labels are placed in an order their
 * drawing sets, routes down first, so that the spec's order of lines does
 * not move them. Says whether every label keeps CLEAR, and how far right the
 * labels reach.
 */
function labelPlaces(
    spec: FlowSpec,
    laid: Layout,
    paths: string[],
    room: Room,
    twoLine = false,
): { places: (LabelPlace | null)[]; clear: boolean; right: number } {
    const routes = paths.map(pathPoints);
    const { fixed, lines } = labelObstacles(laid, routes);
    const labelled: Box[] = [];
    const places: (LabelPlace | null)[] = spec.edges.map(() => null);
    let clear = true;
    let right = -Infinity;
    // A route that goes out sideways first, a loop or a long route, runs down or up its second line.
    const sideways = (route: Point[]) => route[1]!.y === route[0]!.y;
    const order = spec.edges
        .flatMap((edge, n) => (edge.label ? [n] : []))
        .sort((p, q) => {
            const [a, b] = [routes[p]!, routes[q]!];

            return (
                Number(sideways(a)) - Number(sideways(b)) ||
                a[0]!.y - b[0]!.y ||
                a[0]!.x - b[0]!.x ||
                a.at(-1)!.y - b.at(-1)!.y ||
                a.at(-1)!.x - b.at(-1)!.x ||
                spec.edges[p]!.label!.localeCompare(spec.edges[q]!.label!) ||
                p - q
            );
        });

    for (const n of order) {
        const edge = spec.edges[n]!;
        const route = routes[n]!;
        const text = `[${edge.label!}]`;
        const width = labelWidth(edge.label!);
        const side = sideways(route);
        const k = side ? 1 : route.length - 2;
        const [from, to] = [route[k]!, route[k + 1]!];
        const x = from.x;
        // A route's last line ends in its arrowhead, 5.25px back from its end.
        const end = k + 1 === route.length - 1 ? to.y - 5.25 * Math.sign(to.y - from.y) : to.y;
        const [high, low] = [Math.min(from.y, end), Math.max(from.y, end)];
        const middle = (high + low) / 2;
        const reach = Math.max(0, Math.floor((low - high - LABEL_H) / 2));
        const outward = side && route[1]!.x < route[0]!.x ? 'left' : 'right';
        const modes: ('on' | 'left' | 'right')[] = side
            ? [outward, 'on', outward === 'right' ? 'left' : 'right']
            : ['on', 'right', 'left'];
        const near = [...fixed, ...lines.flatMap((line, m) => (m === n ? [] : line)), ...labelled];
        let best: { box: Box; style: CSSProperties; lines: string[]; gap: number } | undefined;

        search: for (const mode of modes) {
            const left = mode === 'on' ? x - width / 2 : mode === 'right' ? x + BESIDE : x - BESIDE - width;
            const area = { left, right: left + width, top: middle - reach - LABEL_H / 2, bottom: middle + reach + LABEL_H / 2 };

            if (area.left < room.left || area.right > room.right) {
                continue;
            }

            const close = near.filter((box) => apart(area, box) < CLEAR);

            // The middle first, then a pixel at a time up and down from it.
            for (let step = 0; step <= 2 * reach; step += 1) {
                const top = middle + (step % 2 === 0 ? step / 2 : -(step + 1) / 2) - LABEL_H / 2;
                const box = { left, right: left + width, top, bottom: top + LABEL_H };
                const gap = Math.min(Infinity, ...close.map((other) => apart(box, other)));
                const style: CSSProperties =
                    mode === 'on'
                        ? { left: x, top: top + LABEL_H / 2 }
                        : mode === 'right'
                          ? { left: x + BESIDE, top: top + LABEL_H / 2, translate: '0 -50%' }
                          : { left: x - BESIDE, top: top + LABEL_H / 2, translate: '-100% -50%' };

                if (!best || gap > best.gap) {
                    best = { box, style, lines: [text], gap };
                }

                if (gap >= CLEAR) {
                    break search;
                }
            }
        }

        // Over its arrow into the stage it goes to: beside the stage, above its last line, clear of its arrowhead.
        const [last, before] = [route.at(-1)!, route.at(-2)!];

        if ((!best || best.gap < CLEAR) && route.length > 2 && last.y === before.y) {
            const target = laid.placed.get(edge.to)!;
            const fromRight = last.x < before.x;
            const own = lines[n]!.slice(0, -1);
            const shapes = [[text], ...(twoLine ? [twoLines(edge.label!)].filter((each) => each !== null) : [])];

            for (const shape of shapes) {
                const across = linesWidth(shape);
                const height = shape.length * LABEL_H;
                const left = fromRight ? target.x + target.w / 2 + CLEAR : target.x - target.w / 2 - CLEAR - across;
                const bottom = last.y - 3 - CLEAR;
                const box = { left, right: left + across, top: bottom - height, bottom };

                if (box.left < room.left || box.right > room.right) {
                    continue;
                }

                const gap = Math.min(Infinity, ...[...near, ...own].map((other) => apart(box, other)));

                if (!best || gap > best.gap) {
                    best = {
                        box,
                        style: {
                            left: fromRight ? box.left : box.right,
                            top: bottom - height / 2,
                            translate: fromRight ? '0 -50%' : '-100% -50%',
                            textAlign: fromRight ? 'left' : 'right',
                            ...(shape.length > 1 ? { whiteSpace: 'pre' } : {}),
                        },
                        lines: shape,
                        gap,
                    };
                }

                if (gap >= CLEAR) {
                    break;
                }
            }
        }

        if (best) {
            labelled.push(best.box);
            places[n] = { style: best.style, lines: best.lines };
            clear &&= best.gap >= CLEAR;
            right = Math.max(right, best.box.right);
        } else {
            const a = laid.placed.get(edge.from)!;
            const b = laid.placed.get(edge.to)!;

            clear = false;
            places[n] = {
                style: placeLabel(
                    edge.label!,
                    { left: x, top: middle },
                    side ? outward : null,
                    room,
                    laid.isBack(edge)
                        ? Math.min(a.y + a.h / 2, b.y + b.h / 2) + 15
                        : // The gap below the higher end of a long line.
                          Math.min(a.y, b.y) + 18 + 15,
                ),
                lines: [text],
            };
        }
    }

    return { places, clear, right };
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
    const boxRef = useRef<HTMLDivElement>(null);
    const room = useFigureRoom(boxRef);
    // Laid out once for each flow, not for each frame of its scroll-in.
    const laid = useMemo(() => layout(spec), [spec]);
    const plan = useMemo(() => flowSchedule(spec, laid), [spec, laid]);
    const fit = useMemo(() => fitFlow(spec, laid, room), [spec, laid, room]);
    const { paths, labels } = fit;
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
        // A drawing too wide for the figure scrolls (see fitFlow).
        <div ref={boxRef} className={fit.scroll ? 'overflow-x-auto' : undefined}>
            <div
                aria-hidden="true"
                className={cn('relative leading-[1.5]', !fit.measured && ['mx-auto', width > WIDTH ? 'min-w-max' : 'max-w-full'])}
                style={{
                    // Where it does not scroll, it ends inside the box that holds it, as what it draws keeps inside the figure.
                    width: fit.measured && !fit.scroll ? Math.min(fit.width, Math.max(0, room.width - fit.offset)) : fit.width,
                    height,
                    ...(fit.measured ? { marginLeft: fit.offset } : {}),
                }}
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
                                // A border sets its own style and width: Tailwind's border reads --tw-border-style, which a shadow root never sets.
                                'absolute rounded-[2px] border-solid [border-width:1px] bg-white/50',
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
                    width={fit.width}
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

                    return (
                        <span
                            key={i}
                            className={edgeLabel}
                            style={{
                                ...labels[i]?.style,
                                opacity: progress(
                                    time,
                                    plan.draw[i]!.start + plan.draw[i]!.length - 100,
                                    200,
                                ),
                            }}
                        >
                            {labels[i]?.lines.join('\n') ?? `[${e.label}]`}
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
                                    // A box-shadow of its own: Tailwind's shadow utilities read --tw-* variables, which a shadow root never sets.
                                    'border-[#f59e0b] [box-shadow:0_0_0_3px_rgba(245,158,11,0.25)]',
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
    // A play lasts at most LONGEST_PLAY_MS: a flow that would take longer plays faster, each part in its turn, so its dot still reaches end.
    const speed = Math.max(1, duration / LONGEST_PLAY_MS);
    const { time: played, replay, canPlay } = useScrollIn(ref, duration / speed);
    const time = played === END ? END : played * speed;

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
            <pre className="overflow-x-auto rounded-[2px] border-solid [border-width:1px] border-docs-ink/15 bg-docs-terminal px-5 py-[18px] font-mono text-[13.5px] leading-[1.75] text-slate-200">
                <code>{source}</code>
            </pre>
            <FlowProblem problem={problem} className="mt-2" />
        </div>
    );
}
