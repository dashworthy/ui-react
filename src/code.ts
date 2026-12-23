// Read-only code, with line numbers, colours for YAML, copy, wrap, highlighted lines and markers.
export { CodeView } from './components/code/code-view';
export type { CodeMarker, CodeMarkerSeverity, CodeViewProps } from './components/code/code-view';

// The tokenizers CodeView colours with: one token list per line. They colour; they never parse or validate.
export { tokenizePlain, tokenizeYaml } from './lib/code/yaml-tokens';
export type { CodeLanguage, CodeToken, CodeTokenKind } from './lib/code/tokens';
