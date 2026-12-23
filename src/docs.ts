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
export { Callout } from './components/docs/callout';
export type { CalloutProps, CalloutVariant } from './components/docs/callout';
export { Step, Steps } from './components/docs/steps';
export type { StepProps, StepsProps } from './components/docs/steps';
export { FieldTable } from './components/docs/field-table';
export type { FieldTableNested, FieldTableProps, FieldTableRow } from './components/docs/field-table';
export { CommandFilter } from './components/docs/command-filter';
export type { CommandFilterGroup, CommandFilterProps, CommandFilterRow } from './components/docs/command-filter';
export { Term, TermCards } from './components/docs/term-cards';
export type { TermCardsProps, TermDefinition, TermProps } from './components/docs/term-cards';
export {
    PageFooter,
    ProgressBar,
    StepHeading,
    TutorialIntro,
    TutorialProvider,
} from './components/docs/tutorial';
export type {
    PageFooterProps,
    ProgressBarProps,
    StepHeadingProps,
    TutorialIntroProps,
    TutorialProviderProps,
} from './components/docs/tutorial';
export { parseProgress, progressKey, useProgress } from './lib/docs/tutorial';
export { OnThisPage } from './components/docs/on-this-page';
export type { OnThisPageProps, TocEntry } from './components/docs/on-this-page';
export { DocsSidebar } from './components/docs/docs-sidebar';
export type { DocsNavGroup, DocsNavItem, DocsPageIcon, DocsSidebarProps } from './components/docs/docs-sidebar';
export { parseOpenGroups, sidebarKey, useOpenGroups } from './lib/docs/sidebar-state';
export type { OpenGroups } from './lib/docs/sidebar-state';
export { DocsSearch } from './components/docs/docs-search';
export type { DocsSearchPage, DocsSearchProps } from './components/docs/docs-search';
export { VersionSelect } from './components/docs/version-select';
export type { DocsVersion, VersionSelectProps } from './components/docs/version-select';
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
