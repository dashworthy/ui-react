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
    disabled: false,
    readOnly: false,
    placeholder: 'Write the instructions',
    minHeight: 160,
    maxHeight: '30rem',
} satisfies MarkdownEditorProps;
