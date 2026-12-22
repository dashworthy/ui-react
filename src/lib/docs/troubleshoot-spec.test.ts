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

    it('gives back null for an empty spec', () => {
        expect(parseTroubleshoot('')).toBeNull();
        expect(parseTroubleshoot('\n\n')).toBeNull();
    });
});
