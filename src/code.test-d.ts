import type { CodeLanguage, CodeMarker, CodeMarkerSeverity, CodeToken, CodeTokenKind, CodeViewProps } from './code';

// tsc (npm run typecheck) fails here if the code entry stops exporting one of its public types.
export type CodePublicTypes = [CodeLanguage, CodeMarker, CodeMarkerSeverity, CodeToken, CodeTokenKind, CodeViewProps];
