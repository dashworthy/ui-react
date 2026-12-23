/*
 * The ./docs entry. It names what it exports, so the docs' internals stay
 * out: the hooks and helpers that animate the figures and terminals
 * (useScrollIn, END, progress, rise, useReveal, stateOf, isAnimated), which
 * serve the docs' own components and need their drawing helpers (paint,
 * typed, Caret); jsonTokens, which colours JSON as outputTokens colours a
 * JSON line; and the resetStored test helper. The docs components import
 * those from their modules.
 */
export { DocsLink, DocsRouterProvider, useDocsRouter } from './components/docs/docs-router';
export type { DocsLinkProps, DocsRouter } from './components/docs/docs-router';
export { FigureFrame } from './components/docs/figure-frame';
export {
    choiceClass,
    choiceText,
    lineStyle,
    OUTPUT_LEAD,
    OutputLine,
    outputTokens,
    TERMINAL_PALETTE,
    TERMINAL_TOKEN_CLASSES,
    TerminalPrefix,
    TerminalWindow,
} from './components/docs/terminal';
export type { LineKind, Token as TerminalToken, TokenColour } from './components/docs/terminal';
export { useStored, writeStored } from './lib/docs/stored';
export { specLines } from './lib/docs/spec-lines';
export * from './components/docs/callout';
export * from './components/docs/steps';
export * from './components/docs/field-table';
export * from './components/docs/command-filter';
export * from './components/docs/term-cards';
export * from './components/docs/tutorial';
export * from './components/docs/on-this-page';
export * from './components/docs/docs-sidebar';
export * from './components/docs/docs-search';
export * from './components/docs/version-select';
export * from './components/docs/shell-code';
export * from './components/docs/code-block';
export * from './components/docs/highlighted-code';
export * from './components/docs/compare';
export * from './components/docs/command-card';
export * from './components/docs/diagram-parts';
export * from './components/docs/flow-diagram';
export * from './lib/docs/flow-spec';
export { FolderTree } from './components/docs/folder-tree';
export type { FolderTreeProps } from './components/docs/folder-tree';
export { parseTree } from './lib/docs/tree-spec';
export type { TreeRowSpec, TreeSpec } from './lib/docs/tree-spec';
export { Lanes } from './components/docs/lanes';
export type { LanesProps } from './components/docs/lanes';
export { parseLanes } from './lib/docs/lanes-spec';
export type { LaneStep, LanesSpec } from './lib/docs/lanes-spec';
export { TerminalFigure } from './components/docs/terminal-figure';
export type { TerminalFigureProps } from './components/docs/terminal-figure';
export { parseTerminal } from './lib/docs/terminal-spec';
export type { TermItem, TerminalSpec, TermWindow } from './lib/docs/terminal-spec';
export { TroubleshootCards } from './components/docs/troubleshoot';
export type { TroubleshootCardsProps } from './components/docs/troubleshoot';
export { parseTroubleshoot } from './lib/docs/troubleshoot-spec';
export type { TroubleshootEntry } from './lib/docs/troubleshoot-spec';
