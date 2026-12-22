import type { NodeKind } from '../../components/docs/diagram-parts';
import { specLines } from './spec-lines';

/*
 * A flow diagram's spec: one statement a line. `a -> b [label]` is a route,
 * `[loop]` makes it a dashed loop, `name [gate]` or `name [command]` gives a
 * node its kind, `name "note"` a note under its name, `group name { a, b }`
 * a group, and `parallel name { a, b }` a parallel stage: a box round its
 * branches, side by side. `start` and `end` are the flow's terminals.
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

/** Reads a flow spec, or null when a line does not fit the grammar. */
export function parseFlow(code: string): FlowSpec | null {
    const { caption, lines } = specLines(code);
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

            if (m[1] === 'group') {
                members.forEach(add);
                groups.push({ name: m[2], members });
                continue;
            }

            // A parallel stage is a box round its branches, side by side.
            const parent = m[2];
            add(parent);
            members.forEach((id) => {
                add(id).parent = parent;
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

        return null;
    }

    if (nodes.size === 0) {
        return null;
    }

    return { caption, nodes: [...nodes.values()], edges, groups };
}
