import { specLines } from './spec-lines';

/*
 * A lanes spec: who calls whom, in turn. A `lanes:` line names the columns,
 * `a | b`, each with an optional short name, `a=Your coding agent`; then
 * each line is a call, `a -> b: text`, or a note in one lane, `note a: text`.
 * A lane is named by its short name, its label, or its label's first word.
 */

export type LaneStep =
    | { type: 'message'; from: number; to: number; text: string }
    | { type: 'note'; lane: number; text: string };

export type LanesSpec = {
    caption: string | null;
    lanes: string[];
    steps: LaneStep[];
};

/** Reads a lanes spec: a `lanes:` line, then `a -> b: text` and `note a: text`. Null when a line does not fit. */
export function parseLanes(code: string): LanesSpec | null {
    const { caption, lines } = specLines(code);
    const head = /^lanes:\s*(.+)$/.exec(lines[0]?.trim() ?? '');

    if (!head) {
        return null;
    }

    const aliases = new Map<string, number>();
    const lanes = head[1].split('|').map((part, i) => {
        const [alias, label] = part.includes('=')
            ? part.split('=').map((s) => s.trim())
            : [null, part.trim()];

        for (const key of [alias, label, label.split(/\s+/)[0]]) {
            if (key) {
                aliases.set(key.toLowerCase(), i);
            }
        }

        return label;
    });
    const lane = (name: string) => aliases.get(name.trim().toLowerCase());
    const steps: LaneStep[] = [];

    for (const raw of lines.slice(1)) {
        const line = raw.trim();
        const note = /^note\s+([^:]+):\s*(.+)$/.exec(line);
        const msg = /^([^:]+?)\s*->\s*([^:]+?)\s*:\s*(.+)$/.exec(line);

        if (note && lane(note[1]) !== undefined) {
            steps.push({
                type: 'note',
                lane: lane(note[1]) as number,
                text: note[2],
            });
        } else if (
            msg &&
            lane(msg[1]) !== undefined &&
            lane(msg[2]) !== undefined
        ) {
            steps.push({
                type: 'message',
                from: lane(msg[1]) as number,
                to: lane(msg[2]) as number,
                text: msg[3],
            });
        } else {
            return null;
        }
    }

    return lanes.length < 2 ? null : { caption, lanes, steps };
}
