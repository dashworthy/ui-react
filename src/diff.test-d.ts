import type { CarriageReturnSide, DiffLine, DiffViewLabels, DiffViewMode, DiffViewProps, FoldedRow, LineDiff, LineEnding, PairedRow, SequenceEdit, WordSegment } from './diff';

// tsc (npm run typecheck) fails here if the diff entry stops exporting one of its public types.
export type DiffPublicTypes = [CarriageReturnSide, DiffLine, DiffViewLabels, DiffViewMode, DiffViewProps, FoldedRow, LineDiff, LineEnding, PairedRow, SequenceEdit, WordSegment];
