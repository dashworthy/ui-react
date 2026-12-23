import type { Decorator, Meta, StoryObj } from '@storybook/react-vite';

import { writeStored } from '../../lib/docs/stored';
import { docsPage, docsStoryParameters } from './docs-story';
import {
    PageFooter,
    progressKey,
    ProgressBar,
    StepHeading,
    TutorialIntro,
    TutorialProvider,
} from './tutorial';

const meta = {
    title: 'Docs/Tutorial',
    decorators: [docsPage],
    parameters: docsStoryParameters,
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

/** Draws a story in an article, where a tutorial page puts these parts, so the article's styles apply. */
const inArticle: Decorator = (Story) => (
    <article className="prose docs-prose max-w-none">
        <Story />
    </article>
);

/** Each step story keeps its progress under its own key, so marking one leaves the other as it is. */
const NOT_DONE = progressKey('0.x', 'story-step-not-done');
const DONE = progressKey('0.x', 'story-step-done');

/** Under the lead of Loom's getting started page: what the reader needs, and what they make. Its items keep the article's links and code. */
export const Intro: Story = {
    decorators: [inArticle],
    render: () => (
        <TutorialIntro
            needs={[
                'Node.js 24.15 or later',
                <code key="git">git</code>,
                <span key="agent">
                    A coding agent, such as <a href="#claude-code">Claude Code</a>
                </span>,
            ]}
            makes="A flow that plans a change, stops for your approval, then builds and reviews it. Then you run a task through it."
        />
    ),
};

/** With only what the reader makes, it spans the width. */
export const IntroMakesOnly: Story = {
    decorators: [inArticle],
    render: () => (
        <TutorialIntro
            makes={
                <>
                    A flow in <code>loom/flows/default.yaml</code> that plans a change and builds it.
                </>
            }
        />
    ),
};

/** A step the reader has not marked. Click the button, named "Mark as done, step 2", to mark it done. */
export const StepNotDone: Story = {
    decorators: [inArticle],
    beforeEach: () => {
        writeStored(NOT_DONE, null);
    },
    render: () => (
        <TutorialProvider storageKey={NOT_DONE}>
            <StepHeading id="2-write-the-workers" number={2} total={5}>
                Write the workers
            </StepHeading>
        </TutorialProvider>
    ),
};

/** A step the reader marked done. */
export const StepDone: Story = {
    decorators: [inArticle],
    beforeEach: () => {
        writeStored(DONE, JSON.stringify(['1-write-the-flow']));
    },
    render: () => (
        <TutorialProvider storageKey={DONE}>
            <StepHeading id="1-write-the-flow" number={1} total={5}>
                Write the flow
            </StepHeading>
        </TutorialProvider>
    ),
};

/** Outside a TutorialProvider, a step has its place and no button. */
export const StepOutsideATutorial: Story = {
    decorators: [inArticle],
    render: () => (
        <StepHeading id="3-check-the-flow" number={3} total={5}>
            Check the flow
        </StepHeading>
    ),
};

/** Over the "On this page" rail: two of getting started's five steps done. */
export const Progress: Story = {
    render: () => (
        <div className="w-[180px]">
            <ProgressBar done={2} total={5} />
        </div>
    ),
};

/** Under a page: where to report a problem, and where to edit it. */
export const Footer: Story = {
    decorators: [inArticle],
    render: () => (
        <PageFooter
            issueUrl="https://github.com/workflowable/loom/issues/new?title=Docs%3A%20Getting%20started"
            editUrl="https://github.com/workflowable/loom/edit/0.x/docs/getting-started.md"
        />
    ),
};

/** With only an issue page. */
export const FooterReportOnly: Story = {
    decorators: [inArticle],
    render: () => (
        <PageFooter issueUrl="https://github.com/workflowable/loom/issues/new?title=Docs%3A%20Getting%20started" />
    ),
};

/** Without either link, the footer draws nothing: the page ends at its last paragraph. */
export const FooterWithoutLinks: Story = {
    decorators: [inArticle],
    render: () => (
        <>
            <p>
                That is the whole tutorial. The next page shows how a flow waits for your answer at a
                gate.
            </p>
            <PageFooter />
        </>
    ),
};
