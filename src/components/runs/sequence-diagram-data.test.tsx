import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunSequence, SequenceFrame, SequenceMessage, SequenceParticipant } from '../../lib/runs/types';
import { SequenceDiagram } from './sequence-diagram';

/*
 | A sequence is a host's data, and #26's rules for a run's data hold here
 | too: ids given twice are named in a development warning, a title that
 | joins data with the diagram's own words sets the data apart (U+2068 …
 | U+2069), and text that is not a string draws as text, or as none.
 */

const T0 = Date.UTC(2026, 11, 22, 14, 0, 0);

const worker = (id: string, extra: Partial<SequenceParticipant> = {}): SequenceParticipant => ({ id, name: id.toUpperCase(), kind: 'worker', ...extra });

const message = (id: string, from: string, to: string, extra: Partial<SequenceMessage> = {}): SequenceMessage => ({
    id,
    from,
    to,
    label: id,
    ...extra,
});

const row = (id: string) => document.querySelector<HTMLElement>(`[data-message-id="${id}"]`)!;
const head = (index: number) => document.querySelectorAll<HTMLElement>('[data-participant-id]')[index];

/** Data as a host's JSON may send it, where the types say a string. */
const loose = <T,>(value: unknown) => value as T;

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe('SequenceDiagram warns of ids given twice', () => {
    /* Each id twice: two with controls in them, then `count` more. */
    const twice = (count: number): RunSequence => ({
        participants: [worker('a'), worker('b')],
        messages: ['a\u202Eb', 'c\nd', ...Array.from({ length: count }, (_, index) => `d${index}`)].flatMap((id) => [
            message(id, 'a', 'b'),
            message(id, 'a', 'b'),
        ]),
    });

    it('names at most 20 ids, then counts the rest, its controls written as escapes, once', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { rerender } = render(<SequenceDiagram sequence={twice(5_000)} now={T0} />);

        rerender(<SequenceDiagram sequence={twice(5_000)} now={T0} />);

        const text = String(warn.mock.calls[0]?.[0]);

        expect(warn).toHaveBeenCalledTimes(1);
        expect(text.length).toBeLessThan(2_000);
        expect(text).toContain('"a\\u{202E}b", "c\\u{A}d", "d0"');
        expect(text).toContain('and 4982 more');
        expect(text).toContain('Each id keeps its first message');
        expect(text).not.toMatch(/[\u202A-\u202E\u2066-\u2069\n]/);
    });

    it('builds no message in production', () => {
        vi.stubEnv('NODE_ENV', 'production');

        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const stringify = vi.spyOn(JSON, 'stringify');

        render(<SequenceDiagram sequence={twice(10)} now={T0} />);

        expect(warn).not.toHaveBeenCalled();
        expect(stringify.mock.calls.filter(([value]) => Array.isArray(value) && value.includes('d0'))).toEqual([]);
    });
});

describe('SequenceDiagram titles that join data with its own words', () => {
    const FSI = '\u2068';
    const PDI = '\u2069';
    /* קבוצה, "group", written as escapes. */
    const GROUP = 'קבוצה';

    it('sets a frame’s kind it does not know, and its label, apart in the tab’s title', () => {
        const frames: SequenceFrame[] = [{ id: 'g', kind: loose<SequenceFrame['kind']>(GROUP), label: 'Verify' }];

        render(<SequenceDiagram sequence={{ participants: [worker('a'), worker('b')], messages: [message('m', 'a', 'b', { frames })] }} now={T0} />);

        expect(row('m').querySelector('[data-part="frame-tab"]')).toHaveAttribute('title', `${FSI}${GROUP}${PDI} · ${FSI}Verify${PDI}`);
    });

    it('sets a known frame’s label apart, but not its own word', () => {
        render(
            <SequenceDiagram
                sequence={{ participants: [worker('a'), worker('b')], messages: [message('m', 'a', 'b', { frames: [{ id: 'l', kind: 'loop', label: 'Until it passes' }] })] }}
                now={T0}
            />,
        );

        expect(row('m').querySelector('[data-part="frame-tab"]')).toHaveAttribute('title', `loop · ${FSI}Until it passes${PDI}`);
    });

    it('sets a participant’s name and description apart in its title, a right-to-left mark left out', () => {
        render(
            <SequenceDiagram
                sequence={{
                    participants: [worker('a', { name: `Name\u200F`, description: '3 tasks done' }), worker('b')],
                    messages: [message('m', 'a', 'b')],
                }}
                now={T0}
            />,
        );

        expect(head(0).querySelector('[title]')).toHaveAttribute('title', `${FSI}Name${PDI}\n${FSI}3 tasks done${PDI}`);
        expect(head(1).querySelector('[title]')).toHaveAttribute('title', 'B');
    });

    it('sets each name apart in the "N more" column’s title', () => {
        const participants = Array.from({ length: 30 }, (_, index) => worker(`p${index}`));

        render(<SequenceDiagram sequence={{ participants, messages: [message('m', 'p0', 'p1')] }} now={T0} />);

        expect(head(23).querySelector('[title]')).toHaveAttribute(
            'title',
            `7 more\n${['P23', 'P24', 'P25', 'P26', 'P27'].map((name) => `${FSI}${name}${PDI}`).join(', ')}, and 2 others`,
        );
    });

    /* #26 departed here: an accessible name gets no isolates, as it is read in order, not laid out. */
    it('keeps the isolates out of the buttons’ names and the words a screen reader hears', () => {
        render(
            <SequenceDiagram
                sequence={{
                    participants: [worker('a'), worker('b')],
                    messages: [message('m', 'a', 'b', { status: 'needs-person', frames: [{ id: 'l', kind: 'loop', label: 'Until it passes' }] })],
                }}
                now={T0}
                onAnswer={vi.fn()}
                onSelect={vi.fn()}
            />,
        );

        expect(screen.getByRole('button', { name: 'Approve m' })).toBeInTheDocument();
        expect(row('m').querySelector('[data-part="select"]')!.getAttribute('aria-label')).not.toMatch(/[\u2068\u2069]/);
    });
});

describe('SequenceDiagram text that is not a string', () => {
    /* The security review's case (F3), with an object or two where text goes. */
    const odd = (): RunSequence => ({
        participants: [
            { id: 'a', name: 'A', kind: 'worker', description: loose<string>(7) },
            { id: 'b', name: 'B', kind: 'worker', caption: loose<string>({}) },
            { id: 'c', name: loose<string>(null), kind: 'tool' },
            { id: 'd', name: '', kind: 'tool' },
        ],
        messages: [
            loose<SequenceMessage>({ id: 'm1', from: 'a', to: 'b' }),
            message('m2', 'a', 'b', { label: loose<string>(null) }),
            message('m3', 'a', 'b', { label: loose<string>(42), detail: loose<string>(7), status: 'failed' }),
            message('m4', 'a', 'b', { label: 'x', frames: [{ id: 'f', kind: 'loop', label: loose<string>(7) }] }),
            message('m5', 'c', 'd', { label: loose<string>({ text: 'hi' }), detail: loose<string>({}) }),
        ],
    });

    it('draws it, a number as text and anything else as none, and steers it by its id when it has no label', () => {
        render(<SequenceDiagram sequence={odd()} now={T0} onSteer={() => undefined} timeZone="UTC" />);

        expect(row('m1')).toHaveTextContent('A to B, call. Done.');
        expect(row('m2')).toHaveTextContent('A to B, call. Done.');
        expect(row('m3')).toHaveTextContent('A to B, call: 42. Failed: 7.');
        expect(row('m4')).toHaveTextContent('In a loop: 7.');
        expect(row('m5')).toHaveTextContent('c to d, call. Done.');
        expect(head(0)).toHaveTextContent('A, a worker: 7');
        expect(screen.getByRole('button', { name: 'Retry 42' })).toBeInTheDocument();
    });

    it('names a participant with no name by its id', () => {
        render(<SequenceDiagram sequence={odd()} now={T0} />);

        expect(head(2)).toHaveTextContent('c, a tool');
        expect(head(3)).toHaveTextContent('d, a tool');
        expect(head(2).querySelector('[title]')).toHaveAttribute('title', 'c');
    });
});

/*
 | A host's JSON may hold a null where a message, a participant or a frame
 | goes, or something other than a list where a list goes. As #26's run
 | tree skips a child that is not an object with an id, and #30, #31 and
 | #33 skip such entries too, the diagram reads the sequence once and draws
 | what is left, rather than throw.
 */
describe('SequenceDiagram entries that are not what the types say', () => {
    const ok = { id: 'm1', from: 'a', to: 'b', label: 'x' };
    const parts = [
        { id: 'a', name: 'A', kind: 'worker' },
        { id: 'b', name: 'B', kind: 'worker' },
    ];
    const cases: [string, unknown, string[]][] = [
        ['a null message', { participants: parts, messages: [null, ok] }, ['m1']],
        ['a message with no id', { participants: parts, messages: [{ from: 'a', to: 'b', label: 'y' }, ok] }, ['m1']],
        ['a null participant', { participants: [null, ...parts], messages: [ok] }, ['m1']],
        ['frames that are an object', { participants: parts, messages: [{ ...ok, frames: {} }] }, ['m1']],
        ['frames that are a number', { participants: parts, messages: [{ ...ok, frames: 5 }] }, ['m1']],
        ['a null frame', { participants: parts, messages: [{ ...ok, frames: [null] }] }, ['m1']],
        ['messages that are not a list', { participants: parts, messages: 'abc' }, []],
        ['participants that are not a list', { participants: {}, messages: [ok] }, ['m1']],
    ];

    it.each(cases)('draws %s, leaving it out', (_name, data, drawn) => {
        expect(() => render(<SequenceDiagram sequence={loose<RunSequence>(data)} now={T0} />)).not.toThrow();
        expect([...document.querySelectorAll<HTMLElement>('[data-message-id]')].map((element) => element.dataset.messageId)).toEqual(drawn);
    });

    it('keeps the frames of a list that are objects with an id, and drops the rest', () => {
        const frames = loose<SequenceFrame[]>([null, { kind: 'loop' }, { id: 'l', kind: 'loop', label: 'Kept' }, 7]);

        render(<SequenceDiagram sequence={{ participants: [worker('a'), worker('b')], messages: [message('m', 'a', 'b', { frames })] }} now={T0} />);

        expect(row('m').querySelectorAll('[data-part="frame"]')).toHaveLength(1);
        expect(row('m')).toHaveTextContent('In a loop: Kept.');
    });
});
