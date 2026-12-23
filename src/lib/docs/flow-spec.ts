import type { NodeKind } from '../../components/docs/diagram-parts';
import { specLines } from './spec-lines';

/*
 * A flow diagram's spec: one statement a line. `a -> b [label]` is a route,
 * `[loop]` makes it a dashed loop, `name [gate]` or `name [command]` gives a
 * node its kind, `name "note"` a note under its name, `group name { a, b }`
 * a group, and `parallel name { a, b }` a parallel stage: a box round its
 * branches, side by side. `start` and `end` are the flow's terminals.
 *
 * The order of the lines does not matter to the drawing: the routes do. A
 * group's members are names, and a parallel stage has branches, none of them
 * itself, another parallel stage or a branch of another, and no route
 * between it and its own branches.
 */

export type FlowNode = {
    id: string;
    kind: NodeKind;
    note?: string;
    terminal: boolean;
    /** The parallel stage that holds this branch. */
    parent?: string;
};

export type FlowEdge = { from: string; to: string; label?: string; loop: boolean };

export type FlowSpec = {
    caption: string | null;
    nodes: FlowNode[];
    edges: FlowEdge[];
    /** A group, or a parallel stage (`parallel: true`) and its branches. */
    groups: { name: string; members: string[]; parallel?: boolean }[];
};

const NAME = String.raw`[A-Za-z0-9][\w.-]*`;

/** A whole name, such as `plan-ok` or `v1.2_check`. */
const IS_NAME = new RegExp(String.raw`^${NAME}$`);

/** A flow read from its spec, or why it cannot be drawn. */
export type FlowReading = { spec: FlowSpec; problem: null } | { spec: null; problem: string };

/** Reads a flow spec, or null when a line does not fit the grammar or the flow cannot be drawn (see readFlow). */
export function parseFlow(code: string): FlowSpec | null {
    return readFlow(code).spec;
}

/**
 * Reads a flow spec: the flow, or why it cannot be drawn, such as the line
 * that fits no statement. Lines may end in `\n`, `\r\n` or `\r`.
 */
export function readFlow(code: string): FlowReading {
    const { caption, lines } = specLines(code.replace(/\r\n?/g, '\n'));
    const fail = (problem: string): FlowReading => ({ spec: null, problem });
    const nodes = new Map<string, FlowNode>();
    const edges: FlowEdge[] = [];
    const groups: FlowSpec['groups'] = [];
    const add = (id: string): FlowNode => {
        let found = nodes.get(id);

        if (!found) {
            const terminal = id === 'start' || id === 'end';
            found = { id, kind: terminal ? 'end' : 'agent', terminal };
            nodes.set(id, found);
        }

        return found;
    };
    const edge = new RegExp(
        String.raw`^(${NAME})\s*->\s*(${NAME})(?:\s*\[([^\]]*)\])?$`,
    );
    const decl = new RegExp(
        String.raw`^(${NAME})(?:\s*\[(agent|command|gate)\])?(?:\s*"([^"]*)")?$`,
    );
    const group = new RegExp(
        String.raw`^(group|parallel)\s+(${NAME})\s*\{([^}]*)\}$`,
    );

    for (const raw of lines) {
        const line = raw.trim();
        let m = edge.exec(line);

        if (m) {
            add(m[1]);
            add(m[2]);
            const parts = (m[3] ?? '')
                .split(',')
                .map((p) => p.trim())
                .filter((p) => p !== '');
            const loop = parts.includes('loop');
            const label = parts.filter((p) => p !== 'loop').join(', ');
            edges.push({
                from: m[1],
                to: m[2],
                loop,
                ...(label !== '' && { label }),
            });
            continue;
        }

        m = group.exec(line);

        if (m) {
            const members = m[3]
                .split(',')
                .map((p) => p.trim())
                .filter((p) => p !== '');
            const odd = members.find((member) => !IS_NAME.test(member));

            if (odd !== undefined) {
                return fail(`${odd} in ${m[2]} is not a name: ${line}`);
            }

            if (m[1] === 'group') {
                members.forEach(add);
                groups.push({ name: m[2], members });
                continue;
            }

            // A parallel stage is a box round its branches, side by side.
            // flowProblem says when a branch already has a stage.
            const parent = m[2];
            add(parent);
            members.forEach((id) => {
                const branch = add(id);

                branch.parent ??= parent;
            });
            groups.push({ name: parent, members, parallel: true });
            continue;
        }

        m = decl.exec(line);

        if (m && m[1] !== 'group' && m[1] !== 'parallel') {
            const n = add(m[1]);

            if (!n.terminal) {
                n.kind = (m[2] as NodeKind | undefined) ?? n.kind;
            }

            if (m[3] !== undefined) {
                n.note = m[3];
            }

            continue;
        }

        return fail(`This line fits no statement: ${line}`);
    }

    const spec = { caption, nodes: [...nodes.values()], edges, groups };
    const problem = flowProblem(spec);

    return problem === null ? { spec, problem: null } : fail(problem);
}

/**
 * Why a flow cannot be drawn, or null when it can: for a flow read from a
 * spec, or one a host built. Its stages have names, once each; its routes
 * join its stages; a group has members; a parallel stage, written once and
 * not start or end, has branches, none of them itself, another parallel
 * stage, a terminal or a branch of another; and no route joins a parallel
 * stage to its own branch.
 */
export function flowProblem(spec: FlowSpec): string | null {
    const ids = new Set<string>();

    for (const node of spec.nodes) {
        if (!IS_NAME.test(node.id)) {
            return `${node.id} is not a name`;
        }

        if (ids.has(node.id)) {
            return `${node.id} is named twice`;
        }

        ids.add(node.id);
    }

    if (ids.size === 0) {
        return 'The flow has no stages';
    }

    for (const edge of spec.edges) {
        for (const end of [edge.from, edge.to]) {
            if (!ids.has(end)) {
                return `The route ${edge.from} -> ${edge.to} joins ${end}, which is not a stage`;
            }
        }
    }

    const parallels = new Set(spec.groups.filter((g) => g.parallel).map((g) => g.name));
    // Each branch, by the parallel stage that holds it.
    const stageOf = new Map<string, string>();
    const written = new Set<string>();

    for (const group of spec.groups) {
        const kind = group.parallel ? 'parallel stage' : 'group';

        if (group.members.length === 0) {
            return `The ${kind} ${group.name} has nothing in it`;
        }

        const missing = group.members.find((member) => !ids.has(member));

        if (missing !== undefined) {
            return `${missing} in ${group.name} is not a stage`;
        }

        if (!group.parallel) {
            continue;
        }

        if (!ids.has(group.name)) {
            return `The parallel stage ${group.name} is not a stage`;
        }

        if (group.name === 'start' || group.name === 'end') {
            return `${group.name} cannot be a parallel stage`;
        }

        if (written.has(group.name)) {
            return `The parallel stage ${group.name} is written twice`;
        }

        written.add(group.name);

        for (const member of group.members) {
            const held = stageOf.get(member);

            if (member === group.name) {
                return `The parallel stage ${group.name} has itself as a branch`;
            }

            if (parallels.has(member)) {
                return `The parallel stage ${member} is a branch of ${group.name}`;
            }

            if (member === 'start' || member === 'end') {
                return `${member} cannot be a branch of ${group.name}`;
            }

            if (held !== undefined && held !== group.name) {
                return `${member} is a branch of ${held} and of ${group.name}`;
            }

            stageOf.set(member, group.name);
        }
    }

    for (const node of spec.nodes) {
        if (node.parent !== stageOf.get(node.id)) {
            return node.parent === undefined
                ? `${node.id} is a branch of ${stageOf.get(node.id)}, but does not say so`
                : `${node.id} names ${node.parent} as its parallel stage, which does not hold it`;
        }
    }

    for (const edge of spec.edges) {
        if (stageOf.get(edge.from) === edge.to || stageOf.get(edge.to) === edge.from) {
            return `The route ${edge.from} -> ${edge.to} joins a parallel stage to its own branch`;
        }
    }

    return null;
}
