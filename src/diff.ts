// Two versions of a text, unified or side by side, with changed words marked and unchanged runs folded.
export { DiffView, SPLIT_MIN_WIDTH } from './components/diff/diff-view';
export type { DiffViewLabels, DiffViewMode, DiffViewProps } from './components/diff/diff-view';
export type { HiddenCharactersWarning } from './components/code/code-tokens';

// The diff DiffView draws: Myers' algorithm on lines, then on words inside a changed line.
export { diffLines, diffSequence, diffWords, foldUnchanged, markChangedWords, pairChanges } from './lib/diff/line-diff';
export type { CarriageReturnSide, DiffLine, FoldedRow, LineDiff, LineEnding, PairedRow, SequenceEdit, WordSegment } from './lib/diff/line-diff';
