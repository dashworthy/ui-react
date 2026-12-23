import type { Meta, StoryObj } from '@storybook/react-vite';

import { docsPage, docsStoryParameters } from './docs-story';
import { FigureFrame } from './figure-frame';

const meta = {
    title: 'Docs/FigureFrame',
    component: FigureFrame,
    decorators: [docsPage],
    parameters: docsStoryParameters,
    args: {
        caption: 'a flow, from start to end',
        label: 'A flow, from start to end',
        children: (
            <div className="flex h-32 items-center justify-center rounded-[2px] border-dashed [border-width:1px] border-docs-line text-sm text-docs-body">
                The figure&apos;s content
            </div>
        ),
    },
} satisfies Meta<typeof FigureFrame>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The caption gets `fig.` in front. */
export const Captioned: Story = {};

/** `plain` shows the caption as it is, such as a code block's file name. */
export const Plain: Story = { args: { caption: 'flows/review.yaml', plain: true } };

export const NoCaption: Story = { args: { caption: null } };

/** With `onReplay`, a ↻ shows at the top right on hover. */
export const Replay: Story = { args: { onReplay: () => {} } };
