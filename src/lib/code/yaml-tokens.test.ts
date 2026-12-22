import { describe, expect, it } from 'vitest';
import type { CodeToken } from './tokens';
import { tokenizePlain, tokenizeYaml } from './yaml-tokens';

/** The tokens of each line, without the whitespace-only `text` tokens, as `kind:text`. */
function kinds(lines: CodeToken[][]): string[][] {
    return lines.map((line) =>
        line.filter((token) => !(token.kind === 'text' && token.text.trim() === '')).map((token) => `${token.kind}:${token.text}`),
    );
}

/** Each line's tokens joined back together. */
function texts(lines: CodeToken[][]): string[] {
    return lines.map((line) => line.map((token) => token.text).join(''));
}

describe('tokenizeYaml', () => {
    it('keeps every character of every line, in order', () => {
        const source = [
            '# a flow',
            'name: "Review #1" # the name',
            'stages:',
            '  - id: plan',
            "    prompt: 'It''s here'",
            '    body: |-',
            '      line one # not a comment',
            '',
            '      line two',
            '    on: {pass: next, fail: [retry, end]}',
            '---',
            '...',
        ].join('\n');

        expect(texts(tokenizeYaml(source))).toEqual(source.split('\n'));
    });

    it('answers one empty line for empty text', () => {
        expect(tokenizeYaml('')).toEqual([[]]);
    });

    it('colours a key, its colon and a plain value', () => {
        expect(kinds(tokenizeYaml('name: Review'))).toEqual([['key:name', 'punctuation::', 'string:Review']]);
    });

    it('keeps a # inside a quoted string out of the comment', () => {
        expect(kinds(tokenizeYaml('title: "Fix #12 # now" # why'))).toEqual([
            ['key:title', 'punctuation::', 'string:"Fix #12 # now"', 'comment:# why'],
        ]);
        expect(kinds(tokenizeYaml("title: 'a # b' # c"))).toEqual([
            ['key:title', 'punctuation::', "string:'a # b'", 'comment:# c'],
        ]);
    });

    it('ends a plain value at a comment, and keeps a # with no space before it in the value', () => {
        expect(kinds(tokenizeYaml('key: value # comment'))).toEqual([['key:key', 'punctuation::', 'string:value', 'comment:# comment']]);
        expect(kinds(tokenizeYaml('colour: red#1'))).toEqual([['key:colour', 'punctuation::', 'string:red#1']]);
    });

    it('colours a whole-line comment and a comment after a list dash', () => {
        expect(kinds(tokenizeYaml('  # indented'))).toEqual([['comment:# indented']]);
        expect(kinds(tokenizeYaml('- # nothing'))).toEqual([['punctuation:-', 'comment:# nothing']]);
    });

    it('tells numbers, booleans and null from strings', () => {
        const lines = kinds(
            tokenizeYaml(
                [
                    'a: 12',
                    'b: -3.5e2',
                    'c: 0x1F',
                    'd: 0o17',
                    'e: .inf',
                    'f: -.Inf',
                    'g: .nan',
                    'h: true',
                    'i: False',
                    'j: null',
                    'k: ~',
                    'l: 12 apples',
                    'm: yes',
                    'n: 1.2.3',
                ].join('\n'),
            ),
        );

        expect(lines.map((line) => line[2])).toEqual([
            'number:12',
            'number:-3.5e2',
            'number:0x1F',
            'number:0o17',
            'number:.inf',
            'number:-.Inf',
            'number:.nan',
            'boolean:true',
            'boolean:False',
            'null:null',
            'null:~',
            'string:12 apples',
            'string:yes',
            'string:1.2.3',
        ]);
    });

    it('colours anchors, aliases and tags', () => {
        expect(kinds(tokenizeYaml('base: &defaults !!map'))).toEqual([['key:base', 'punctuation::', 'anchor:&defaults', 'tag:!!map']]);
        expect(kinds(tokenizeYaml('copy: *defaults'))).toEqual([['key:copy', 'punctuation::', 'alias:*defaults']]);
        expect(kinds(tokenizeYaml('when: !date 2026-12-22'))).toEqual([['key:when', 'punctuation::', 'tag:!date', 'string:2026-12-22']]);
        expect(kinds(tokenizeYaml('<<: *defaults'))).toEqual([['key:<<', 'punctuation::', 'alias:*defaults']]);
    });

    it('colours document markers only at the start of a line', () => {
        expect(kinds(tokenizeYaml('---\na: 1\n...\n--- # next'))).toEqual([
            ['punctuation:---'],
            ['key:a', 'punctuation::', 'number:1'],
            ['punctuation:...'],
            ['punctuation:---', 'comment:# next'],
        ]);
        expect(kinds(tokenizeYaml('a: ---'))).toEqual([['key:a', 'punctuation::', 'string:---']]);
    });

    it('colours list dashes, nested dashes and a dash-led plain value', () => {
        expect(kinds(tokenizeYaml('- - one\n- -two\n-'))).toEqual([
            ['punctuation:-', 'punctuation:-', 'string:one'],
            ['punctuation:-', 'string:-two'],
            ['punctuation:-'],
        ]);
    });

    it('colours a quoted key', () => {
        expect(kinds(tokenizeYaml('"on: pass": go\n\'x\': 1'))).toEqual([
            ['key:"on: pass"', 'punctuation::', 'string:go'],
            ["key:'x'", 'punctuation::', 'number:1'],
        ]);
    });

    it('keeps a colon with no space after it in a plain value', () => {
        expect(kinds(tokenizeYaml('url: http://x.io:8080/a'))).toEqual([['key:url', 'punctuation::', 'string:http://x.io:8080/a']]);
    });

    it('colours a block scalar and every line of its body, blank lines and # included, until the indent falls back', () => {
        const lines = kinds(
            tokenizeYaml(
                [
                    'prompt: |',
                    '  You are a reviewer. # stays text',
                    '',
                    '    Indented more.',
                    'next: >-',
                    '  folded',
                    'after: 1',
                ].join('\n'),
            ),
        );

        expect(lines).toEqual([
            ['key:prompt', 'punctuation::', 'block:|'],
            ['string:You are a reviewer. # stays text'],
            [],
            ['string:Indented more.'],
            ['key:next', 'punctuation::', 'block:>-'],
            ['string:folded'],
            ['key:after', 'punctuation::', 'number:1'],
        ]);
    });

    it('reads a block scalar with an indent indicator and a comment after its marker', () => {
        expect(kinds(tokenizeYaml('body: |2+ # keep\n   text\nend: 1'))).toEqual([
            ['key:body', 'punctuation::', 'block:|2+', 'comment:# keep'],
            ['string:text'],
            ['key:end', 'punctuation::', 'number:1'],
        ]);
    });

    it('reads a block scalar under a list dash', () => {
        expect(kinds(tokenizeYaml('- |\n  one\n- two'))).toEqual([['punctuation:-', 'block:|'], ['string:one'], ['punctuation:-', 'string:two']]);
    });

    it('ends a block scalar at the end of the text', () => {
        expect(kinds(tokenizeYaml('a: |\n  b'))).toEqual([['key:a', 'punctuation::', 'block:|'], ['string:b']]);
    });

    it('colours a quoted string that runs on to the next lines', () => {
        expect(kinds(tokenizeYaml('a: "one\n  two\n  three" # c\nb: 1'))).toEqual([
            ['key:a', 'punctuation::', 'string:"one'],
            ['string:two'],
            ['string:three"', 'comment:# c'],
            ['key:b', 'punctuation::', 'number:1'],
        ]);
    });

    it('reads escaped quotes in both quote styles', () => {
        expect(kinds(tokenizeYaml('a: "say \\"hi\\"" # c\nb: \'it\'\'s\' # d'))).toEqual([
            ['key:a', 'punctuation::', 'string:"say \\"hi\\""', 'comment:# c'],
            ['key:b', 'punctuation::', "string:'it''s'", 'comment:# d'],
        ]);
    });

    it('colours flow mappings and sequences, with their keys and values', () => {
        expect(kinds(tokenizeYaml('on: {pass: next, fail: [retry, 3, null]}'))).toEqual([
            [
                'key:on',
                'punctuation::',
                'punctuation:{',
                'key:pass',
                'punctuation::',
                'string:next',
                'punctuation:,',
                'key:fail',
                'punctuation::',
                'punctuation:[',
                'string:retry',
                'punctuation:,',
                'number:3',
                'punctuation:,',
                'null:null',
                'punctuation:]',
                'punctuation:}',
            ],
        ]);
    });

    it('carries a flow collection on to the next line', () => {
        expect(kinds(tokenizeYaml('tools: [read,\n  write]'))).toEqual([
            ['key:tools', 'punctuation::', 'punctuation:[', 'string:read', 'punctuation:,'],
            ['string:write', 'punctuation:]'],
        ]);
    });

    it('never throws on text that is not YAML, and keeps every character', () => {
        const junk = ['::: ]]} {{ "unclosed', "'also", '- - - : : #', '\t\tkey:\tvalue', '&', '*', '!', '|x', '>'].join('\n');

        expect(texts(tokenizeYaml(junk))).toEqual(junk.split('\n'));
    });

    it('reads Windows line endings as line breaks and keeps no carriage return in a token', () => {
        const lines = tokenizeYaml('a: 1\r\nb: two\r\n');

        expect(kinds(lines)).toEqual([['key:a', 'punctuation::', 'number:1'], ['key:b', 'punctuation::', 'string:two'], []]);
        expect(lines.flat().some((token) => token.text.includes('\r'))).toBe(false);
    });

    it('colours a Mill-shaped flow with its workers and prompts written in', () => {
        const flow = [
            'name: review-and-ship',
            'version: 7',
            'stages:',
            '  - name: plan',
            '    type: agent',
            '    worker:',
            '      name: planner',
            '      version: 3',
            '      model: opus',
            '      tools: [read, grep]',
            '    prompt:',
            '      name: plan-the-change',
            '      version: 12',
            '      text: |',
            '        Read {{ticket.body}} and write a plan.',
            '        # Keep it short.',
            '    gates:',
            '      - name: approve-plan',
            '        ask: "Ship the plan?"',
            '    routes:',
            '      - to: build',
            '        when: {value: approved, equals: true}',
            '      - to: end # rejected',
            '  - name: build',
            '    type: command',
            '    run: npm test',
        ].join('\n');

        const lines = tokenizeYaml(flow);
        const found = (kind: string, text: string) =>
            lines.some((line) => line.some((token) => token.kind === kind && token.text === text));

        expect(texts(lines)).toEqual(flow.split('\n'));
        expect(found('key', 'stages')).toBe(true);
        expect(found('number', '7')).toBe(true);
        expect(found('block', '|')).toBe(true);
        expect(found('string', 'Read {{ticket.body}} and write a plan.')).toBe(true);
        expect(found('string', '# Keep it short.')).toBe(true);
        expect(found('string', '"Ship the plan?"')).toBe(true);
        expect(found('boolean', 'true')).toBe(true);
        expect(found('comment', '# rejected')).toBe(true);
        expect(found('key', 'gates')).toBe(true);
        expect(found('string', 'npm test')).toBe(true);
    });
});

describe('tokenizePlain', () => {
    it('answers one text token per non-empty line and keeps every character', () => {
        expect(tokenizePlain('a: 1\n\n# b\r\nc')).toEqual([
            [{ kind: 'text', text: 'a: 1' }],
            [],
            [{ kind: 'text', text: '# b' }],
            [{ kind: 'text', text: 'c' }],
        ]);
    });
});
