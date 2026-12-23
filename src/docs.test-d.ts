import type {
    DocsLinkProps,
    DocsRouter,
    LineKind,
    OnThisPageProps,
    PageFooterProps,
    ProgressBarProps,
    Reveal,
    StepHeadingProps,
    TerminalToken,
    TocEntry,
    TokenColour,
    TutorialIntroProps,
    TutorialProviderProps,
} from './docs';

// tsc (npm run typecheck) fails here if the docs entry stops exporting one of its public types.
export type DocsPublicTypes = [
    DocsLinkProps,
    DocsRouter,
    LineKind,
    Reveal,
    TerminalToken,
    TokenColour,
    TutorialProviderProps,
    StepHeadingProps,
    TutorialIntroProps,
    ProgressBarProps,
    PageFooterProps,
    OnThisPageProps,
    TocEntry,
];
