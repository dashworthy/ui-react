import type {
    CodeBlockProps,
    CodeTab,
    CommandCardOption,
    CommandCardProps,
    CompareSide,
    DocsLinkProps,
    DocsRouter,
    LineKind,
    Reveal,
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
    Reveal,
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
