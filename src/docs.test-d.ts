import type {
    CalloutProps,
    CalloutVariant,
    DocsLinkProps,
    DocsRouter,
    FieldTableNested,
    FieldTableProps,
    FieldTableRow,
    LineKind,
    StepProps,
    StepsProps,
    TerminalToken,
    TokenColour,
} from './docs';

// tsc (npm run typecheck) fails here if the docs entry stops exporting one of its public types.
export type DocsPublicTypes = [
    DocsLinkProps,
    DocsRouter,
    LineKind,
    TerminalToken,
    TokenColour,
    CalloutProps,
    CalloutVariant,
    StepProps,
    StepsProps,
    FieldTableNested,
    FieldTableProps,
    FieldTableRow,
];
