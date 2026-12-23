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
export {
    chunks,
    commandTokens,
    isShell,
    ShellCliProvider,
    ShellCode,
    ShellCommandLine,
    shellCopyText,
    ShellInline,
    useShellCli,
} from './components/docs/shell-code';
export type { ShellCli } from './components/docs/shell-code';
export { CodeBlock, CopyButton } from './components/docs/code-block';
export type { CodeBlockProps, CodeTab } from './components/docs/code-block';
export { HighlightedCode } from './components/docs/highlighted-code';
export { Compare } from './components/docs/compare';
export type { CompareSide } from './components/docs/compare';
export { COMMAND_MODE_KEY, CommandCard } from './components/docs/command-card';
export type { CommandCardOption, CommandCardProps, ValueCheck } from './components/docs/command-card';
export { ArrowMarkers, Connector, DIAGRAM_LINE, DIAGRAM_LOOP, edgeLabel, nodeClasses, NodeMark } from './components/docs/diagram-parts';
export type { NodeKind } from './components/docs/diagram-parts';
export { FlowCanvas, FlowDiagram } from './components/docs/flow-diagram';
export type { FlowDiagramProps } from './components/docs/flow-diagram';
export { flowProblem, parseFlow, readFlow } from './lib/docs/flow-spec';
export type { FlowEdge, FlowNode, FlowReading, FlowSpec } from './lib/docs/flow-spec';
