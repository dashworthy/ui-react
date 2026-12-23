import { specLines } from './spec-lines';

/*
 * A lanes spec: who calls whom, in turn. A `lanes:` line names the columns,
 * `a | b`, each with an optional short name, `a=Your coding agent`; then
 * each line is a call, `a -> b: text`, or a note in one lane, `note a: text`.
 * A lane is named by its short name, its label, or its label's first word.
 * The parser splits each line at its first `:` and `->` by index, so its time
 * grows with the spec's length, however a line is written.
 */

export type LaneStep =
    | { type: 'message'; from: number; to: number; text: string }
    | { type: 'note'; lane: number; text: string };

export type LanesSpec = {
    caption: string | null;
    lanes: string[];
    steps: LaneStep[];
};

/** A line split at its first `:`, each side trimmed: null without a colon or text after it. */
function splitColon(line: string): { head: string; text: string } | null {
    const colon = line.indexOf(':');

    if (colon === -1) {
        return null;
    }

    const text = line.slice(colon + 1).trim();

    return text === '' ? null : { head: line.slice(0, colon).trim(), text };
}

/** The first word of a label. */
function firstWord(label: string): string {
    const space = label.search(/\s/);

    return space === -1 ? label : label.slice(0, space);
}

/** Reads a lanes spec: a `lanes:` line, then `a -> b: text` and `note a: text`. Null when a line does not fit. */
export function parseLanes(code: string): LanesSpec | null {
    const { caption, lines } = specLines(code.replace(/\r\n?/g, '\n'));
    const first = lines[0]?.trim() ?? '';

    if (!first.startsWith('lanes:') || first.slice('lanes:'.length).trim() === '') {
        return null;
    }

    const parts = first
        .slice('lanes:'.length)
        .split('|')
        .map((part) => {
            // Split at the first `=`, so a label may hold one.
            const equals = part.indexOf('=');

            return equals === -1
                ? { alias: null, label: part.trim() }
                : { alias: part.slice(0, equals).trim(), label: part.slice(equals + 1).trim() };
        });
    const lanes = parts.map((part) => part.label);
    // Short names and labels first, then first words where no lane has them:
    // so `hooks=git hooks` cannot take `git` from a lane named git.
    const names = new Map<string, number>();
    const name = (key: string | null, i: number, overwrite: boolean) => {
        if (key && (overwrite || !names.has(key.toLowerCase()))) {
            names.set(key.toLowerCase(), i);
        }
    };

    parts.forEach((part, i) => {
        name(part.alias, i, true);
        name(part.label, i, true);
    });
    parts.forEach((part, i) => name(firstWord(part.label), i, false));

    const lane = (key: string) => names.get(key.trim().toLowerCase());
    const steps: LaneStep[] = [];

    for (const raw of lines.slice(1)) {
        const line = raw.trim();
        const split = splitColon(line);

        if (split === null) {
            return null;
        }

        const { head, text } = split;
        // `note a`, with a space or tab after `note`.
        const noteLane = /^note\s/.test(head) ? lane(head.slice('note'.length)) : undefined;

        if (noteLane !== undefined) {
            steps.push({ type: 'note', lane: noteLane, text });
            continue;
        }

        const arrow = head.indexOf('->');
        const from = arrow === -1 ? undefined : lane(head.slice(0, arrow));
        const to = arrow === -1 ? undefined : lane(head.slice(arrow + 2));

        if (from === undefined || to === undefined) {
            return null;
        }

        steps.push({ type: 'message', from, to, text });
    }

    return lanes.length < 2 ? null : { caption, lanes, steps };
}
