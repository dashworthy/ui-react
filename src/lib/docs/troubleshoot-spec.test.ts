import { describe, expect, it } from 'vitest';

import { parseTroubleshoot } from './troubleshoot-spec';

const reason = [
    'symptom: You left out the reason',
    'message: --reason is required',
    'fix: Give `--reason`.',
    'try:',
    '  $ loom end r-0001',
    '  ✕ loom: --reason is required',
    'then:',
    '  $ loom end r-0001 --reason "superseded"',
    '  ✓ r-0001 ended: abandoned',
].join('\n');

describe('parseTroubleshoot', () => {
    it('reads an entry: its symptom, message and fix, and the lines under try and then', () => {
        expect(parseTroubleshoot(reason)).toEqual([
            {
                symptom: 'You left out the reason',
                message: '--reason is required',
                fix: 'Give `--reason`.',
                wrong: ['$ loom end r-0001', '✕ loom: --reason is required'],
                right: ['$ loom end r-0001 --reason "superseded"', '✓ r-0001 ended: abandoned'],
            },
        ]);
    });

    it('splits entries at blank lines', () => {
        const spec = parseTroubleshoot(`${reason}\n\n${reason.replace('You left out', 'You forgot')}\n`);

        expect(spec?.map((entry) => entry.symptom)).toEqual(['You left out the reason', 'You forgot the reason']);
    });

    it('keeps the indent past the first two spaces', () => {
        const spec = parseTroubleshoot(
            reason.replace('  ✕ loom: --reason is required', '  gate plan-ok (on leaving plan):\n    Build to this plan?'),
        );

        expect(spec?.[0].wrong).toEqual(['$ loom end r-0001', 'gate plan-ok (on leaving plan):', '  Build to this plan?']);
    });

    it('reads the fields in any order', () => {
        const spec = parseTroubleshoot(
            ['try:', '  $ loom end r-0001', 'fix: Give `--reason`.', 'then:', '  ✓ ended', 'message: m', 'symptom: s'].join('\n'),
        );

        expect(spec?.[0]).toMatchObject({ symptom: 's', message: 'm', wrong: ['$ loom end r-0001'], right: ['✓ ended'] });
    });

    it('gives back null when a field is missing', () => {
        expect(parseTroubleshoot(reason.replace('message: --reason is required\n', ''))).toBeNull();
        expect(parseTroubleshoot(reason.replace(/then:[\s\S]*/, 'then:'))).toBeNull();
    });

    it('gives back null for a line that fits none', () => {
        expect(parseTroubleshoot(reason.replace('  $ loom end r-0001\n', '$ loom end r-0001\n'))).toBeNull();
        expect(parseTroubleshoot(`cause: a typo\n${reason}`)).toBeNull();
    });

    it('gives back null when any entry does not parse', () => {
        expect(parseTroubleshoot(`${reason}\n\nsymptom: only a symptom`)).toBeNull();
    });

    it('reads CRLF line endings, and a blank line of spaces between entries', () => {
        expect(parseTroubleshoot(reason.replaceAll('\n', '\r\n'))).toEqual(parseTroubleshoot(reason));
        expect(parseTroubleshoot(`${reason}\r\n   \r\n${reason}`)).toHaveLength(2);
    });

    it('reads long hostile lines in time that grows with their length', () => {
        const hostile = {
            'spaces in a field before a lone CR': `symptom:${' '.repeat(20_000)}x\ry`,
            'a long field': `${reason}\n`.replace('symptom: You left out the reason', `symptom: ${'x '.repeat(100_000)}`),
            'many blank lines': `${reason}${'\n \n'.repeat(50_000)}${reason}`,
        };

        for (const [name, code] of Object.entries(hostile)) {
            const start = performance.now();
            parseTroubleshoot(code);

            expect.soft(performance.now() - start, name).toBeLessThan(1000);
        }
    });

    it('gives back null for an empty spec', () => {
        expect(parseTroubleshoot('')).toBeNull();
        expect(parseTroubleshoot('\n\n')).toBeNull();
    });
});
