import type {
    DocsLinkProps,
    DocsRouter,
    FolderTreeProps,
    LanesProps,
    LanesSpec,
    LaneStep,
    LineKind,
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
    TerminalToken,
    TokenColour,
    FolderTreeProps,
    TreeRowSpec,
    TreeSpec,
    LanesProps,
    LaneStep,
    LanesSpec,
];
