import { describe, expectTypeOf, it } from 'vitest';

import type { MarkdownEditorLabels, MarkdownEditorProps, MarkdownEditorTab, MarkdownPreviewLabels, MarkdownPreviewProps } from './markdown';

// tsc (npm run typecheck) fails here if the markdown entry stops exporting one of its public types.
export type MarkdownPublicTypes = [MarkdownEditorLabels, MarkdownEditorProps, MarkdownEditorTab, MarkdownPreviewLabels, MarkdownPreviewProps];

type Words<T> = { [K in keyof T]: T[K] extends string ? K : never }[keyof T];

// tsc fails here if a label's parameters or result change: numbers come as numbers, and each word is a string, as it
// ends up in an attribute, a title or the text.
describe('the markdown labels, by type', () => {
    it('take the editor’s keys and character codes, and give strings', () => {
        expectTypeOf<MarkdownEditorProps['labels']>().toEqualTypeOf<Partial<MarkdownEditorLabels> | undefined>();
        expectTypeOf<MarkdownEditorLabels['shortcut']>().toEqualTypeOf<(label: string, key: string, mac: boolean) => string>();
        expectTypeOf<MarkdownEditorLabels['specialCharacter']>().toEqualTypeOf<(code: number) => string>();
        expectTypeOf<MarkdownEditorLabels['markdownPreview']>().toEqualTypeOf<Partial<MarkdownPreviewLabels>>();
        expectTypeOf<Words<MarkdownEditorLabels>>().toEqualTypeOf<
            | 'formatting'
            | 'heading'
            | 'bold'
            | 'italic'
            | 'bulletList'
            | 'numberedList'
            | 'inlineCode'
            | 'codeBlock'
            | 'link'
            | 'diagram'
            | 'write'
            | 'preview'
            | 'nothingToPreview'
            | 'newDiagram'
            | 'linkAddress'
            | 'selectionDeleted'
        >();
    });

    it('take the preview’s hosts, references and seconds, numbers as numbers, and give strings', () => {
        expectTypeOf<MarkdownPreviewProps['labels']>().toEqualTypeOf<Partial<MarkdownPreviewLabels> | undefined>();
        expectTypeOf<MarkdownPreviewLabels['imageNotLoaded']>().toEqualTypeOf<(host: string) => string>();
        expectTypeOf<MarkdownPreviewLabels['backToReference']>().toEqualTypeOf<(reference: number, citation: number) => string>();
        expectTypeOf<MarkdownPreviewLabels['diagramTookTooLong']>().toEqualTypeOf<(seconds: number) => string>();
        expectTypeOf<Words<MarkdownPreviewLabels>>().toEqualTypeOf<
            | 'image'
            | 'footnotes'
            | 'diagramFailed'
            | 'frameDidNotStart'
            | 'frameRemoved'
            | 'mermaidDidNotStart'
            | 'mermaidHoldsScriptTag'
            | 'mermaidGaveNoReason'
        >();
    });
});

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
