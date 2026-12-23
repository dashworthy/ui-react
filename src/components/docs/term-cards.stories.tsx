import type { Meta, StoryObj } from '@storybook/react-vite';

import { docsPage, docsStoryParameters } from './docs-story';
import { Term, TermCards } from './term-cards';
import type { TermDefinition } from './term-cards';

const GLOSSARY = '/docs/loom/0.x/getting-started#words-youll-see';

/** Loom's glossary, from the "Words you'll see" table of its Getting started page. */
const TERMS: Record<string, TermDefinition> = {
    flow: {
        term: 'Flow',
        meaning: (
            <>
                A YAML file in <code>loom/flows/</code> that lists the stages of a task.
            </>
        ),
        text: 'A YAML file in loom/flows/ that lists the stages of a task.',
        page: { title: 'Flows and stages', url: '/docs/loom/0.x/flows-and-stages' },
    },
    stage: {
        term: 'Stage',
        meaning: 'One step of a flow.',
        page: { title: 'Flows and stages', url: '/docs/loom/0.x/flows-and-stages' },
    },
    gate: {
        term: 'Gate',
        meaning: 'A stop where a person approves or rejects.',
        page: { title: 'Gates', url: '/docs/loom/0.x/gates' },
    },
    run: {
        term: 'Run',
        meaning: 'One task that goes through a flow.',
        page: { title: 'Runs', url: '/docs/loom/0.x/runs' },
    },
    'recorded value': {
        term: 'Recorded value',
        meaning: (
            <>
                A typed value that a stage records, kept as <code>&lt;stage&gt;.&lt;name&gt;</code>.
            </>
        ),
        text: 'A typed value that a stage records, kept as <stage>.<name>.',
        page: { title: 'Recorded values', url: '/docs/loom/0.x/recorded-values' },
    },
    outcome: {
        term: 'Outcome',
        meaning: (
            <>
                How a run ends: <code>done</code>, <code>blocked</code>, <code>failed</code> or{' '}
                <code>abandoned</code>.
            </>
        ),
        text: 'How a run ends: done, blocked, failed or abandoned.',
        page: { title: 'Runs', url: '/docs/loom/0.x/runs#end-a-run-that-will-not-finish' },
    },
};

/** Opens the card of the term with this name, as focus does. */
const focusTerm = (name: string) =>
    async function play({ canvasElement }: { canvasElement: HTMLElement }) {
        canvasElement.querySelector<HTMLAnchorElement>(`a.docs-term[data-term="${name}"]`)?.focus();
    };

const meta = {
    title: 'Docs/TermCards',
    component: TermCards,
    decorators: [docsPage],
    parameters: docsStoryParameters,
    args: {
        terms: TERMS,
        glossary: GLOSSARY,
        children: (
            <article className="prose docs-prose max-w-none">
                <p>
                    A <Term name="flow">flow</Term> lists the <Term name="stage">stages</Term> of a task. Each{' '}
                    <Term name="run">run</Term> goes through them, one at a time. A{' '}
                    <Term name="gate">gate</Term> stops the run until a person approves it, and a stage can keep a{' '}
                    <Term name="recorded value">recorded value</Term> for the stages after it. When the run ends, its{' '}
                    <Term name="outcome">outcome</Term> says how.
                </p>
            </article>
        ),
    },
} satisfies Meta<typeof TermCards>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Hover or focus a bold word to open its card. */
export const Paragraph: Story = {};

/** The card of `gate`, open: the word, its meaning, and the page that explains it. */
export const CardOpen: Story = { play: focusTerm('gate') };

/** A meaning with code. */
export const MeaningWithCode: Story = { play: focusTerm('recorded value') };

/** A word whose glossary row names no page (here `outcome`'s, taken away): the card links to the glossary only. */
export const NoPage: Story = {
    args: { terms: { ...TERMS, outcome: { ...TERMS.outcome!, page: null } } },
    play: focusTerm('outcome'),
};
