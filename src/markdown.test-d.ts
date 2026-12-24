import type { MarkdownEditorProps, MarkdownEditorTab, MarkdownPreviewProps } from './markdown';

// tsc (npm run typecheck) fails here if the markdown entry stops exporting one of its public types.
export type MarkdownPublicTypes = [MarkdownEditorProps, MarkdownEditorTab, MarkdownPreviewProps];

// The props a form needs, by the names a form gives them.
export const formProps = {
    value: 'text',
    onChange: (_value: string) => {},
    name: 'instructions',
    id: 'instructions',
    'aria-labelledby': 'instructions-label',
    'aria-describedby': 'instructions-error',
    'aria-invalid': true,
    'aria-required': true,
    disabled: false,
    readOnly: false,
    placeholder: 'Write the instructions',
    minHeight: 160,
    maxHeight: '30rem',
    imageOrigins: ['http://127.0.0.2'],
} satisfies MarkdownEditorProps;

// A saved version, with the origins whose images it may show.
export const savedVersion = {
    markdown: '![The flow](http://127.0.0.2/flow.png)',
    imageOrigins: ['http://127.0.0.2'] as const,
    'aria-label': 'Instructions, version 4',
} satisfies MarkdownPreviewProps;
