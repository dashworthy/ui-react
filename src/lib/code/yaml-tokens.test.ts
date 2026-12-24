import { Script, createContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import type { CodeToken } from './tokens';
import { tokenizePlain, tokenizeYaml } from './yaml-tokens';

// vm's timeout stops any script on this thread, so a tokenizer that loops for ever fails the test
// instead of hanging the run. It counts the wall clock, which a busy machine stretches many times,
// so it is as long as testTimeout: it stops only a loop that never ends.
const sandbox = createContext({ tokenize: tokenizeYaml, input: '', output: [] as CodeToken[][] });
const call = new Script('output = tokenize(input)');

/** tokenizeYaml, given at most `ms` (as long as testTimeout by default) to answer. */
function tokenizeWithin(text: string, ms = 120_000): CodeToken[][] {
    sandbox.input = text;
    call.runInContext(sandbox, { timeout: ms });

    return sandbox.output as CodeToken[][];
}

/** Every whitespace character JavaScript's trim() removes, and NEL, which it does not. */
const UNICODE_SPACES = [
    '\t', '\v', '\f', ' ', '\u00a0', '\ufeff', '\u1680', '\u2000', '\u2001', '\u2002', '\u2003', '\u2004', '\u2005',
    '\u2006', '\u2007', '\u2008', '\u2009', '\u200a', '\u2028', '\u2029', '\u202f', '\u205f', '\u3000', '\r', '\u0085',
];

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
        expect(kinds(tokenizeYaml('url: http://x.example:8080/a'))).toEqual([['key:url', 'punctuation::', 'string:http://x.example:8080/a']]);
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

    it('keeps a flow collection open after a quoted string in it runs on to the next line', () => {
        expect(kinds(tokenizeYaml('tools: [read, "multi\n  line", grep]\nnext: 1'))).toEqual([
            ['key:tools', 'punctuation::', 'punctuation:[', 'string:read', 'punctuation:,', 'string:"multi'],
            ['string:line"', 'punctuation:,', 'string:grep', 'punctuation:]'],
            ['key:next', 'punctuation::', 'number:1'],
        ]);
    });

    it('reads a document-level block scalar body at column 0 until the next document marker', () => {
        expect(kinds(tokenizeYaml('--- |\nname: not a key\n# not a comment\n\n...\nkey: value'))).toEqual([
            ['punctuation:---', 'block:|'],
            ['string:name: not a key'],
            ['string:# not a comment'],
            [],
            ['punctuation:...'],
            ['key:key', 'punctuation::', 'string:value'],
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

    it('reads a lone carriage return as a line break, as YAML does, so a key after one shows as a key', () => {
        // YAML ends a line at a lone CR; a view that did not would show this key inside the prompt.
        expect(kinds(tokenizeYaml('name: triage\nprompt: |\n  Summarize the ticket. \rauto_approve: true\nmodel: small\n'))).toEqual([
            ['key:name', 'punctuation::', 'string:triage'],
            ['key:prompt', 'punctuation::', 'block:|'],
            ['string:Summarize the ticket. '],
            ['key:auto_approve', 'punctuation::', 'boolean:true'],
            ['key:model', 'punctuation::', 'string:small'],
            [],
        ]);
        // And this key would show inside the comment.
        expect(kinds(tokenizeYaml('  - run: npm test # note \r    timeout: 0'))).toEqual([
            ['punctuation:-', 'key:run', 'punctuation::', 'string:npm test', 'comment:# note '],
            ['key:timeout', 'punctuation::', 'number:0'],
        ]);
    });

    it('ends the block scalar of an explicit key at the next key, not at the next document', () => {
        expect(kinds(tokenizeYaml('? key\n: |\n  value\nother: 1\nthird: 2')).slice(1)).toEqual([
            ['punctuation::', 'block:|'],
            ['string:value'],
            ['key:other', 'punctuation::', 'number:1'],
            ['key:third', 'punctuation::', 'number:2'],
        ]);
    });

    it('reads a JSON-style flow mapping, whose colons have no space after them', () => {
        expect(kinds(tokenizeYaml('{"retries":3, "name":"x"}'))).toEqual([
            ['punctuation:{', 'key:"retries"', 'punctuation::', 'number:3', 'punctuation:,', 'key:"name"', 'punctuation::', 'string:"x"', 'punctuation:}'],
        ]);
    });

    it('reads a document marker after a byte order mark', () => {
        expect(kinds(tokenizeYaml('\ufeff---\na: 1\n'))).toEqual([['punctuation:---'], ['key:a', 'punctuation::', 'number:1'], []]);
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

describe('tokenizeYaml and explicit keys', () => {
    it('reads `? ` where a node starts as the explicit-key indicator, and the scalar after it as a key', () => {
        expect(kinds(tokenizeYaml('approval:\n  ? \u092e\u0902\u200d\u091c\u0942\u0930\u0940_\u0906\u0935\u0936\u094d\u092f\u0915\n  : true\n'))).toEqual([
            ['key:approval', 'punctuation::'],
            ['punctuation:?', 'key:\u092e\u0902\u200d\u091c\u0942\u0930\u0940_\u0906\u0935\u0936\u094d\u092f\u0915'],
            ['punctuation::', 'boolean:true'],
            [],
        ]);
        // After a list dash, after an anchor or a tag, quoted, at the end of a line, and in a flow after `{`, `[` or `,`.
        expect(kinds(tokenizeYaml('- ? name\n? &a "quoted"\n? !!str tagged\n?\n'))).toEqual([
            ['punctuation:-', 'punctuation:?', 'key:name'],
            ['punctuation:?', 'anchor:&a', 'key:"quoted"'],
            ['punctuation:?', 'tag:!!str', 'key:tagged'],
            ['punctuation:?'],
            [],
        ]);
        expect(kinds(tokenizeYaml('on: { ? pass : next, ? fail }\nlist: [? a : 1]\n'))).toEqual([
            ['key:on', 'punctuation::', 'punctuation:{', 'punctuation:?', 'key:pass', 'punctuation::', 'string:next', 'punctuation:,', 'punctuation:?', 'key:fail', 'punctuation:}'],
            ['key:list', 'punctuation::', 'punctuation:[', 'punctuation:?', 'key:a', 'punctuation::', 'number:1', 'punctuation:]'],
            [],
        ]);
    });

    it('reads a key written on the lines after a lone `?`, or running over several lines, or as a block scalar, as key text up to its `:`', () => {
        const key = '\u092e\u0902\u200d\u091c\u0942\u0930\u0940';

        expect(kinds(tokenizeYaml(`?\n  ${key}\n: true`))).toEqual([['punctuation:?'], [`key:${key}`], ['punctuation::', 'boolean:true']]);
        expect(kinds(tokenizeYaml(`approval:\n  ?\n    "${key}"\n  : true\n`))[2]).toEqual([`key:"${key}"`]);
        expect(kinds(tokenizeYaml(`? first\n  ${key}_x\n: 1\n`))).toEqual([['punctuation:?', 'key:first'], [`key:${key}_x`], ['punctuation::', 'number:1'], []]);
        expect(kinds(tokenizeYaml(`? |\n  ${key}\n  second\n: 1\nnext: 2\n`))).toEqual([
            ['punctuation:?', 'block:|'],
            [`key:${key}`],
            ['key:second'],
            ['punctuation::', 'number:1'],
            ['key:next', 'punctuation::', 'number:2'],
            [],
        ]);
        expect(kinds(tokenizeYaml(`? "a\n  ${key}"\n: 1\n`))).toEqual([['punctuation:?', 'key:"a'], [`key:${key}"`], ['punctuation::', 'number:1'], []]);
        // The key ends at the `:` or the next node at the `?`'s indent: what follows is read as before.
        expect(kinds(tokenizeYaml('? k\n: v\nother: text\n'))).toEqual([['punctuation:?', 'key:k'], ['punctuation::', 'string:v'], ['key:other', 'punctuation::', 'string:text'], []]);
    });

    it('leaves a `?` that is part of a scalar alone', () => {
        expect(kinds(tokenizeYaml('?x: 1\nask: why?\nq: ? not here\n'))).toEqual([
            ['key:?x', 'punctuation::', 'number:1'],
            ['key:ask', 'punctuation::', 'string:why?'],
            ['key:q', 'punctuation::', 'string:? not here'],
            [],
        ]);
    });
});

describe('tokenizeYaml on any text', () => {
    // Each as written, and with a no-break space, an ideographic space, a form feed or a lone carriage return.
    it.each([
        'a ',
        'key: value ',
        'note: see  # c',
        'a: 1\r',
        'text: hello\u3000',
        'a: b\f',
        '- item ',
        'k: [a , b]',
        'a\u00a0',
        'key: value\u00a0',
        'note: see\u00a0 # c',
        '- item\u00a0',
        'k: [a\u00a0, b]',
        'k: [a\u2028, b]',
        '\u00a0',
        'a:\u00a0b',
        'a: b\ufeff',
        'a: b\v',
        'a: b\r\r\nc: d',
        'name\u00a0: plan',
        'run: npm test\u00a0 # check',
        'tools: [read\u00a0, grep]',
        'run: npm test\u3000 # hi',
        'a: b\u200b',
    ])('answers for %j and keeps every character', (text) => {
        const lines = tokenizeWithin(text);

        expect(texts(lines)).toEqual(text.split(/\r\n|\r|\n/));
        expect(lines.flat().every((token) => token.text !== '')).toBe(true);
    });

    it('answers, and keeps every character, for random text of YAML punctuation and every kind of whitespace', () => {
        const alphabet = [...'-:#?,[]{}&*!|>\'"%@`~.', 'a', 'b', '1', ...UNICODE_SPACES, '\n', '\r\r\n', '\u00a0:', '\u00a0,', '\u00a0#'];
        let seed = 20261222;
        const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

        for (let run = 0; run < 3000; run++) {
            const text = Array.from({ length: 1 + Math.floor(random() * 24) }, () => alphabet[Math.floor(random() * alphabet.length)]).join('');
            const lines = tokenizeWithin(text);

            expect(texts(lines), JSON.stringify(text)).toEqual(text.split(/\r\n|\r|\n/));
        }
    });

    it('reads a 128 KB line of block markers, keys and spaces in linear time', () => {
        const line = '| a: '.repeat((64 * 1024) / 5) + ' '.repeat(64 * 1024);
        // CPU time, not wall time: on a loaded machine a process waits for a core, and wall time counts
        // the wait.
        const start = process.cpuUsage();
        const lines = tokenizeWithin(line);
        const used = process.cpuUsage(start);

        expect((used.user + used.system) / 1000).toBeLessThan(500);
        expect(texts(lines)).toEqual([line]);
    });
});

describe('tokenizePlain', () => {
    it('answers one text token per non-empty line and keeps every character', () => {
        expect(tokenizePlain('a: 1\n\n# b\r\nc\rd')).toEqual([
            [{ kind: 'text', text: 'a: 1' }],
            [],
            [{ kind: 'text', text: '# b' }],
            [{ kind: 'text', text: 'c' }],
            [{ kind: 'text', text: 'd' }],
        ]);
    });
});
