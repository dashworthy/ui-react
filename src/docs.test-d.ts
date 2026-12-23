import type {
    CodeBlockProps,
    CodeTab,
    CommandCardOption,
    CommandCardProps,
    CompareSide,
    DocsLinkProps,
    DocsRouter,
    LineKind,
    ShellCli,
    TerminalToken,
    TokenColour,
    ValueCheck,
} from './docs';

// tsc (npm run typecheck) fails here if the docs entry stops exporting one of its public types.
export type DocsPublicTypes = [
    DocsLinkProps,
    DocsRouter,
    LineKind,
    TerminalToken,
    TokenColour,
    ShellCli,
    CodeBlockProps,
    CodeTab,
    CompareSide,
    CommandCardOption,
    CommandCardProps,
    ValueCheck,
];
