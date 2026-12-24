import type { ReactNode } from 'react';
import { describe, expectTypeOf, it } from 'vitest';

import type {
    CarriageReturnSide,
    DiffLine,
    DiffViewLabels,
    DiffViewMode,
    DiffViewProps,
    FoldedRow,
    HiddenCharactersWarning,
    LineDiff,
    LineEnding,
    PairedRow,
    SequenceEdit,
    WordSegment,
} from './diff';

// tsc (npm run typecheck) fails here if the diff entry stops exporting one of its public types.
export type DiffPublicTypes = [
    CarriageReturnSide,
    DiffLine,
    DiffViewLabels,
    DiffViewMode,
    DiffViewProps,
    FoldedRow,
    HiddenCharactersWarning,
    LineDiff,
    LineEnding,
    PairedRow,
    SequenceEdit,
    WordSegment,
];

type Words<T> = { [K in keyof T]: T[K] extends string ? K : never }[keyof T];

// tsc fails here if a label's parameters or result change: numbers come as numbers, side labels and notes as nodes to
// place, and a word that ends up in an attribute is a string.
describe('the diff view labels, by type', () => {
    it('take numbers as numbers, and side labels and notes as nodes to place', () => {
        expectTypeOf<DiffViewLabels['name']>().toEqualTypeOf<(oldLabel: ReactNode, newLabel: ReactNode, label: ReactNode | null) => ReactNode>();
        expectTypeOf<DiffViewLabels['sides']>().toEqualTypeOf<(oldLabel: ReactNode, newLabel: ReactNode) => ReactNode>();
        expectTypeOf<DiffViewLabels['summary']>().toEqualTypeOf<(added: number, removed: number) => string>();
        expectTypeOf<DiffViewLabels['hiddenCharacters']>().toEqualTypeOf<(warning: HiddenCharactersWarning) => ReactNode>();
        expectTypeOf<HiddenCharactersWarning>().toEqualTypeOf<{ example: string; drawnAsText: number; sample: string | undefined; perView: number; perLabel: number }>();
        expectTypeOf<DiffViewLabels['onlyEndingsDiffer']>().toEqualTypeOf<(note: ReactNode) => ReactNode>();
        expectTypeOf<DiffViewLabels['endingsDiffer']>().toEqualTypeOf<(note: ReactNode) => ReactNode>();
        expectTypeOf<DiffViewLabels['endingsDifferOn']>().toEqualTypeOf<(count: number, oldLabel: ReactNode, newLabel: ReactNode, ending: string) => ReactNode>();
        expectTypeOf<DiffViewLabels['endingsUse']>().toEqualTypeOf<(oldLabel: ReactNode, oldEnding: string, newLabel: ReactNode, newEnding: string) => ReactNode>();
        expectTypeOf<DiffViewLabels['lineEnding']>().toEqualTypeOf<(ending: LineEnding) => string>();
        expectTypeOf<DiffViewLabels['rowsCut']>().toEqualTypeOf<(drawn: number, all: number, changedLeft: number) => string>();
        expectTypeOf<DiffViewLabels['showUnchanged']>().toEqualTypeOf<(count: number) => string>();
        expectTypeOf<DiffViewLabels['showMore']>().toEqualTypeOf<(count: number, unit: 'line' | 'row') => string>();
        expectTypeOf<DiffViewLabels['pastEdge']>().toEqualTypeOf<(line: number, columns: number) => string>();
        expectTypeOf<DiffViewLabels['lineColumn']>().toEqualTypeOf<(side: ReactNode) => ReactNode>();
        expectTypeOf<Words<DiffViewLabels>>().toEqualTypeOf<
            | 'added'
            | 'removed'
            | 'layout'
            | 'unified'
            | 'split'
            | 'splitNeedsWidth'
            | 'noChanges'
            | 'approximate'
            | 'wordsApproximate'
            | 'noNewline'
            | 'changeColumn'
            | 'codeColumn'
        >();
    });
});
