import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { InputError } from '../input-error';
import { Label } from '../label';
import { BROKEN_DIAGRAM, CODE_AND_TABLE, DIAGRAM, INSTRUCTIONS, InShadowRoot } from './markdown-fixtures';
import { MarkdownEditor } from './markdown-editor';
import type { MarkdownEditorProps } from './markdown-editor';

/** The editor as a form draws it: a label above, and an error below when there is one. */
function Field({ error, ...props }: MarkdownEditorProps & { error?: string }) {
    const [value, setValue] = useState(props.value ?? '');

    return (
        <div className="grid w-[44rem] max-w-full gap-2">
            <Label id="instructions-label">Worker instructions</Label>
            <MarkdownEditor
                {...props}
                id="instructions"
                name="instructions"
                aria-labelledby="instructions-label"
                aria-describedby={error ? 'instructions-error' : undefined}
                aria-invalid={error ? true : undefined}
                value={value}
                onChange={setValue}
            />
            <InputError id="instructions-error" message={error} />
        </div>
    );
}

const meta = {
    title: 'Markdown/MarkdownEditor',
    component: MarkdownEditor,
    parameters: { layout: 'padded' },
    args: { placeholder: 'Tell the worker what to do, in markdown' },
    render: (args) => <Field {...args} />,
} satisfies Meta<typeof Field>;

export default meta;

type Story = StoryObj<typeof meta>;

/** No text yet: the placeholder shows, at the editor's least height. */
export const Empty: Story = {};

/** Worker instructions, with the markdown coloured as it is typed. */
export const Filled: Story = { args: { value: INSTRUCTIONS } };

/** Invalid: a red border, and the error below describes the text box. */
export const WithError: Story = {
    args: { value: '' },
    render: (args) => <Field {...args} error="Write what the worker should do." />,
};

/** Disabled: no editing, no toolbar, and a form does not post it. Preview still shows. */
export const Disabled: Story = { args: { value: INSTRUCTIONS, disabled: true } };

/** Read-only: the text can be selected and copied, and a form posts it, but not changed. */
export const ReadOnly: Story = { args: { value: INSTRUCTIONS, readOnly: true } };

/** Preview: a table and a TypeScript block, coloured by Shiki as the docs code blocks are. */
export const PreviewCodeAndTable: Story = { args: { value: CODE_AND_TABLE, defaultTab: 'preview' } };

/** Preview: a ```mermaid block drawn as a diagram. Mermaid loads only now. */
export const PreviewDiagram: Story = { args: { value: DIAGRAM, defaultTab: 'preview' } };

/** Preview: a diagram mermaid cannot read shows why, with its source, and the rest still shows. */
export const PreviewInvalidDiagram: Story = { args: { value: BROKEN_DIAGRAM, defaultTab: 'preview' } };

const dark: Story['decorators'] = [
    (Story) => (
        <div className="dark rounded-lg bg-background p-4 text-foreground">
            <Story />
        </div>
    ),
];

/** The dark theme, writing. */
export const Dark: Story = {
    args: { value: INSTRUCTIONS },
    parameters: { themes: { themeOverride: 'dark' } },
    decorators: dark,
};

/** The dark theme, in Preview: the diagram in mermaid's dark theme, the code and the table. */
export const DarkPreview: Story = {
    args: { value: `${DIAGRAM}\n${CODE_AND_TABLE}`, defaultTab: 'preview' },
    parameters: { themes: { themeOverride: 'dark' } },
    decorators: dark,
};

/** Inside a shadow root, as an app that holds its UI in a web component draws it: CodeMirror mounts and styles itself there. */
export const InAShadowRoot: Story = {
    args: { value: INSTRUCTIONS },
    render: (args) => (
        <InShadowRoot>
            <Field {...args} />
        </InShadowRoot>
    ),
};
