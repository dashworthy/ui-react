import { splitLines } from './tokens';
import type { CodeToken, CodeTokenKind } from './tokens';

export { tokenizePlain } from './tokens';

/**
 * What runs on from one line to the next. Each ends at the first non-blank line indented no
 * deeper than the node it belongs to, so one unclosed quote or bracket can't colour the rest of a
 * file. A block scalar of the document itself (indent -1) runs to the next document marker. An
 * explicit key (`? `) runs on over the lines indented deeper than its `?`, up to its `:`, and every
 * scalar in it is key text; `key` marks a block scalar or quote that is that key, and a flow whose
 * `?` has its key still to come.
 */
type Carry =
    | { kind: 'none' }
    | { kind: 'block'; indent: number; key?: boolean }
    | { kind: 'quote'; quote: '"' | "'"; indent: number; flow?: { depth: number; indent: number }; key?: boolean }
    | { kind: 'flow'; depth: number; indent: number; key?: boolean }
    | { kind: 'key'; indent: number };

const DOCUMENT_MARKER = /^(?:---|\.\.\.)(?=\s|$)/;
const BYTE_ORDER_MARK = '\ufeff';

/** Whether a line is a document marker (`---` or `...`), after a byte order mark if it has one. */
const isDocumentMarker = (line: string) => DOCUMENT_MARKER.test(line.startsWith(BYTE_ORDER_MARK) ? line.slice(1) : line);

const NONE: Carry = { kind: 'none' };

const NULLS = /^(?:null|Null|NULL|~)$/;
const BOOLEANS = /^(?:true|True|TRUE|false|False|FALSE)$/;
const NUMBERS = [
    /^[-+]?(?:\d+|\d*\.\d+|\d+\.\d*)(?:[eE][-+]?\d+)?$/,
    /^0x[0-9a-fA-F]+$/,
    /^0o[0-7]+$/,
    /^[-+]?\.(?:inf|Inf|INF)$/,
    /^\.(?:nan|NaN|NAN)$/,
];

/** The kind of a plain (unquoted) value, by YAML 1.2's core schema. */
function scalarKind(text: string): CodeTokenKind {
    if (NULLS.test(text)) {
        return 'null';
    }

    if (BOOLEANS.test(text)) {
        return 'boolean';
    }

    return NUMBERS.some((pattern) => pattern.test(text)) ? 'number' : 'string';
}

/** YAML's own whitespace: a space or a tab. Every other character, a no-break space included, is content. */
const isSpace = (char: string | undefined) => char === ' ' || char === '\t';

/** The index of the first character at or after `at` that is not a space or a tab. */
function skipSpaces(line: string, at: number): number {
    let end = at;

    while (isSpace(line[end])) {
        end++;
    }

    return end;
}
const isFlowIndicator = (char: string | undefined) => char === ',' || char === '[' || char === ']' || char === '{' || char === '}';

/** Whether a colon at `at` ends a key: a space, the line's end, or (in a flow) an indicator follows it. */
function endsKey(line: string, at: number, inFlow: boolean): boolean {
    const next = line[at + 1];

    return line[at] === ':' && (next === undefined || isSpace(next) || (inFlow && isFlowIndicator(next)));
}

/** The index just past a quoted scalar opened at `start`, or -1 when the line ends first. */
function closeQuote(line: string, start: number, quote: '"' | "'"): number {
    for (let at = start; at < line.length; at++) {
        if (quote === '"' && line[at] === '\\') {
            at++;
        } else if (line[at] === quote) {
            if (quote === "'" && line[at + 1] === "'") {
                at++;
            } else {
                return at + 1;
            }
        }
    }

    return -1;
}

/** A line's tokens, gathering runs of whitespace into one text token. */
class LineTokens {
    readonly tokens: CodeToken[] = [];

    push(kind: CodeTokenKind, text: string): void {
        if (text === '') {
            return;
        }

        const last = this.tokens.at(-1);

        if (kind === 'text' && last?.kind === 'text') {
            last.text += text;
        } else {
            this.tokens.push({ kind, text });
        }
    }
}

/** Whether a flow has just started a node: nothing yet on the line, or `[`, `{` or `,` the last token before the spaces. */
function startsFlowNode(tokens: CodeToken[]): boolean {
    for (let at = tokens.length - 1; at >= 0; at--) {
        const token = tokens[at];

        if (token.kind !== 'text') {
            return token.kind === 'punctuation' && (token.text === '[' || token.text === '{' || token.text === ',');
        }
    }

    return true;
}

const indentOf = (line: string) => line.length - line.trimStart().length;
const isBlank = (line: string) => line.trim() === '';

/** Whether a carried state ends at this line: it is not blank and no deeper than its node. */
function carryEnds(carry: Carry, line: string): boolean {
    if (carry.kind === 'block' && carry.indent < 0) {
        return isDocumentMarker(line);
    }

    if (carry.kind === 'none' || isBlank(line) || indentOf(line) > carry.indent) {
        return false;
    }

    // A flow collection may close at its key's own indent: `tools: [\n  read,\n]`.
    return !(carry.kind === 'flow' && (line.trimStart().startsWith(']') || line.trimStart().startsWith('}')));
}

/** Tokenizes one line, given what the line before carried on, and answers what this one carries on. */
function tokenizeLine(line: string, carried: Carry): { tokens: CodeToken[]; carry: Carry } {
    const out = new LineTokens();
    let carry = carryEnds(carried, line) ? NONE : carried;
    let at = 0;

    const leading = indentOf(line);
    out.push('text', line.slice(0, leading));
    at = leading;

    if (carry.kind === 'block') {
        out.push(carry.key ? 'key' : 'string', line.slice(at));

        return { tokens: out.tokens, carry };
    }

    // A line inside an explicit key that runs on from its `?`: every scalar on it is key text.
    const keyLine = carry.kind === 'key';

    if (carry.kind === 'quote') {
        const end = closeQuote(line, at, carry.quote);

        if (end === -1) {
            out.push(carry.key ? 'key' : 'string', line.slice(at));

            return { tokens: out.tokens, carry };
        }

        out.push(carry.key ? 'key' : 'string', line.slice(at, end));
        at = end;
        // A quote inside a flow collection hands the line back to the flow once it closes.
        carry = carry.flow ? { kind: 'flow', depth: carry.flow.depth, indent: carry.flow.indent } : NONE;
    }

    let depth = carry.kind === 'flow' ? carry.depth : 0;
    let flowIndent = carry.kind === 'flow' ? carry.indent : leading;
    let next: Carry = NONE;
    // The column of the node this line opens: its last key, else its last dash, else its indent.
    let nodeIndent = leading;
    // Whether the line has a key or a list dash yet: a block marker at column 0 without one is the document's own.
    let hasNode = false;
    let onlyDashes = true;
    // In a flow, a colon right after a quoted key needs no space after it, as in JSON: {"a":1}.
    let jsonColon = -1;
    // After the explicit-key indicator (`? `), the next scalar is a key, with or without a colon after
    // it, on this line or (in a flow) the next one.
    let explicitKey = carry.kind === 'flow' && carry.key === true;
    // The column of this line's `?`, from which the key may run on over the next lines.
    let questionAt = -1;

    // A document marker starts its line, after a byte order mark if there is one.
    if (depth === 0 && (at === 0 || (at === 1 && line[0] === BYTE_ORDER_MARK)) && isDocumentMarker(line)) {
        out.push('punctuation', line.slice(at, at + 3));
        at += 3;
        onlyDashes = false;
    }

    while (at < line.length) {
        const char = line[at];

        if (isSpace(char)) {
            const stop = skipSpaces(line, at);
            out.push('text', line.slice(at, stop));
            at = stop;
            continue;
        }

        if (char === '#' && (at === 0 || isSpace(line[at - 1]))) {
            out.push('comment', line.slice(at));
            break;
        }

        if (depth === 0 && char === '-' && onlyDashes && (line[at + 1] === undefined || isSpace(line[at + 1]))) {
            out.push('punctuation', '-');
            nodeIndent = at;
            hasNode = true;
            at++;
            continue;
        }

        // The explicit-key indicator: `?`, then a space or the line's end, where a node starts (after the
        // indent or a list dash, or in a flow after `[`, `{` or `,`).
        if (char === '?' && (line[at + 1] === undefined || isSpace(line[at + 1])) && (depth === 0 ? onlyDashes : startsFlowNode(out.tokens))) {
            out.push('punctuation', '?');
            explicitKey = true;
            questionAt = depth === 0 ? at : -1;
            onlyDashes = false;
            nodeIndent = at;
            hasNode = true;
            at++;
            continue;
        }

        onlyDashes = false;

        if (char === '[' || char === '{') {
            if (depth === 0) {
                flowIndent = nodeIndent;
            }

            out.push('punctuation', char);
            depth++;
            at++;
            continue;
        }

        if (char === ']' || char === '}' || (char === ',' && depth > 0)) {
            out.push('punctuation', char);
            depth = char === ',' ? depth : Math.max(0, depth - 1);
            at++;
            continue;
        }

        if (char === '&' || char === '*' || char === '!') {
            const rest = line.slice(at + 1);
            const end = rest.search(depth > 0 ? /[\s,[\]{}]/ : /\s/);
            const stop = end === -1 ? line.length : at + 1 + end;
            out.push(char === '&' ? 'anchor' : char === '*' ? 'alias' : 'tag', line.slice(at, stop));
            at = stop;
            continue;
        }

        if ((char === '|' || char === '>') && depth === 0) {
            // A block scalar's marker: `|` or `>`, its indicators, then only spaces or a comment.
            let markerEnd = at + 1;

            while (markerEnd < line.length && /[0-9+-]/.test(line[markerEnd])) {
                markerEnd++;
            }

            const rest = skipSpaces(line, markerEnd);

            if (rest === line.length || (line[rest] === '#' && rest > markerEnd)) {
                out.push('block', line.slice(at, markerEnd));
                next = { kind: 'block', indent: !hasNode && leading === 0 ? -1 : nodeIndent, key: explicitKey || keyLine };
                at = markerEnd;
                continue;
            }
        }

        if (char === '"' || char === "'") {
            const end = closeQuote(line, at + 1, char);

            if (end === -1) {
                const key = explicitKey || keyLine;
                out.push(key ? 'key' : 'string', line.slice(at));
                const flow = depth > 0 ? { depth, indent: flowIndent } : undefined;

                return { tokens: out.tokens, carry: { kind: 'quote', quote: char, indent: flow ? flowIndent : nodeIndent, flow, key } };
            }

            const colon = skipSpaces(line, end);
            const isJsonKey = depth > 0 && line[colon] === ':';
            const isKey = explicitKey || keyLine || isJsonKey || endsKey(line, colon, depth > 0);
            out.push(isKey ? 'key' : 'string', line.slice(at, end));
            jsonColon = isJsonKey ? colon : -1;
            explicitKey = false;

            if (isKey) {
                nodeIndent = at;
                hasNode = true;
            }

            at = end;
            continue;
        }

        if (char === ':' && (at === jsonColon || endsKey(line, at, depth > 0))) {
            out.push('punctuation', ':');

            // A colon with no key before it is an explicit key's value (`? key` then `: value`):
            // the node is at the colon, so a block scalar after it ends at the next key.
            if (!hasNode && depth === 0) {
                nodeIndent = at;
                hasNode = true;
            }

            at++;
            continue;
        }

        // A plain scalar runs to a comment, a key's colon, the line's end or (in a flow) an indicator.
        let end = at;

        while (end < line.length) {
            if (line[end] === '#' && isSpace(line[end - 1])) {
                break;
            }

            if (endsKey(line, end, depth > 0) || (depth > 0 && isFlowIndicator(line[end]))) {
                break;
            }

            end++;
        }

        // The scalar ends before its trailing spaces and tabs. Its first character is never one
        // (the loop reads those as text above), so the scalar is never empty and `at` always moves on.
        let stop = end;

        while (stop > at + 1 && isSpace(line[stop - 1])) {
            stop--;
        }

        const text = line.slice(at, stop);
        const isKey = explicitKey || keyLine || endsKey(line, end, depth > 0);
        out.push(isKey ? 'key' : scalarKind(text), text);
        explicitKey = false;

        if (isKey) {
            nodeIndent = at;
            hasNode = true;
        }

        at = stop;
    }

    if (depth > 0) {
        return { tokens: out.tokens, carry: { kind: 'flow', depth, indent: flowIndent, key: explicitKey || undefined } };
    }

    if (next.kind !== 'none') {
        return { tokens: out.tokens, carry: next };
    }

    // An explicit key runs on over the next lines indented deeper than its `?`, up to its `:`.
    if (questionAt >= 0) {
        return { tokens: out.tokens, carry: { kind: 'key', indent: questionAt } };
    }

    return { tokens: out.tokens, carry: keyLine ? carry : next };
}

/**
 * Splits YAML into coloured tokens, line by line: keys, quoted and plain strings, numbers,
 * booleans, null, comments, anchors, aliases, tags, block scalars and their bodies, document
 * markers, list dashes and flow collections. It colours only: it never parses or validates, never
 * throws, and joining a line's tokens gives the line back.
 */
export function tokenizeYaml(text: string): CodeToken[][] {
    let carry: Carry = NONE;

    return splitLines(text).map((line) => {
        const result = tokenizeLine(line, carry);
        carry = result.carry;

        return result.tokens;
    });
}
