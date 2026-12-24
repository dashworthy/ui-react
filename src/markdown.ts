// A markdown editor (CodeMirror, a formatting toolbar, Write and Preview tabs) and the read-only preview it draws.
// Its own entry, so an app that does not use it never loads CodeMirror; mermaid loads only when a diagram is drawn.
export { MarkdownEditor } from './components/markdown/markdown-editor';
export type { MarkdownEditorLabels, MarkdownEditorProps, MarkdownEditorTab } from './components/markdown/markdown-editor';
export { MarkdownPreview } from './components/markdown/markdown-preview';
export type { MarkdownPreviewLabels, MarkdownPreviewProps } from './components/markdown/markdown-preview';
