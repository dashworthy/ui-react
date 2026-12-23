import type {
    DocsLinkProps,
    DocsRouter,
    FolderTreeProps,
    LanesProps,
    LaneStep,
    LanesSpec,
    LineKind,
    Reveal,
    TerminalToken,
    TokenColour,
    TreeRowSpec,
    TreeSpec,
} from './docs';

// tsc (npm run typecheck) fails here if the docs entry stops exporting one of its public types.
export type DocsPublicTypes = [
    DocsLinkProps,
    DocsRouter,
    LineKind,
    Reveal,
    TerminalToken,
    TokenColour,
    FolderTreeProps,
    TreeRowSpec,
    TreeSpec,
    LanesProps,
    LaneStep,
    LanesSpec,
];
