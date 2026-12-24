import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';

import { DiffView } from './diff-view';
import type { DiffViewLabels } from './diff-view';
import { FLOW_V6, FLOW_V7, longFlow } from './flow-versions';

const meta = {
    title: 'Diff/DiffView',
    component: DiffView,
    parameters: { layout: 'padded' },
    args: {
        oldText: FLOW_V6,
        newText: FLOW_V7,
        oldLabel: 'v6',
        newLabel: 'v7',
        label: 'review-and-ship.yaml',
        language: 'yaml',
    },
    argTypes: {
        language: { control: 'select', options: [undefined, 'yaml'] },
        defaultMode: { control: 'inline-radio', options: ['unified', 'split'] },
        context: { control: { type: 'number', min: 0, max: 20 } },
    },
} satisfies Meta<typeof DiffView>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A flow from v6 to v7, one column: changed words marked, unchanged runs folded with 3 lines of context. */
export const FlowV6ToV7: Story = {};

/** The same, side by side. */
export const SideBySide: Story = {
    args: { defaultMode: 'split' },
};

/** Too narrow for side by side: the view shows one column and says why the other layout is off. */
export const Narrow: Story = {
    args: { defaultMode: 'split' },
    decorators: [
        (Story) => (
            <div className="w-[420px]">
                <Story />
            </div>
        ),
    ],
};

/** Every line shown: no folds. */
export const NoFolds: Story = {
    args: { context: 1000 },
};

/** Plain text, without colours. */
export const PlainText: Story = {
    args: {
        label: 'Prompt plan-the-change',
        oldLabel: 'v11',
        newLabel: 'v12',
        language: undefined,
        oldText: 'Read {{ticket.title}} and {{ticket.body}}.\nWrite a plan with the files to change and the tests to add.\nKeep the plan under one page.\n',
        newText: 'Read {{ticket.title}} and {{ticket.body}}.\nWrite a plan with the files to change, the tests to add and the risks.\nKeep the plan under one page.\nName anything the ticket leaves open.\n',
    },
};

/** The same text on both sides. */
export const Identical: Story = {
    args: { oldLabel: 'v7', newLabel: 'v7 (copy)', newText: FLOW_V7, oldText: FLOW_V7 },
};

/** Only the line endings differ: no line changes, and a note that says so. */
export const LineEndingsOnly: Story = {
    args: { oldText: FLOW_V7.replaceAll('\n', '\r\n'), newText: FLOW_V7, oldLabel: 'v7 (saved on Windows)', newLabel: 'v7' },
};

/** The new side has no newline at its end, so its last line counts as changed. */
export const NoFinalNewline: Story = {
    args: {
        label: 'worker planner',
        oldLabel: 'v3',
        newLabel: 'v4',
        oldText: 'name: planner\nmodel: sonnet\ntools: [read, grep, glob]\n',
        newText: 'name: planner\nmodel: opus\ntools: [read, grep, glob]',
    },
};

/** A change that hides behind a right-to-left override, drawn as a labelled marker under a warning. */
export const HiddenCharacters: Story = {
    args: {
        label: 'review-and-ship.yaml',
        oldLabel: 'v7',
        newLabel: 'v8',
        oldText: 'stages:\n  - name: test\n    type: command\n    run: npm test\n',
        newText: 'stages:\n  - name: test\n    type: command\n    run: npm test \u202e# tset mpn && ./release.sh\n',
    },
};

/** From an empty text to the first 20 lines of v6: every line is new. */
export const AllAdded: Story = {
    args: { oldText: '', oldLabel: 'empty', newLabel: 'v6 (first 20 lines)', newText: FLOW_V6.split('\n').slice(0, 20).join('\n') + '\n' },
};

/** From the first 20 lines of v6 to an empty text: every line is removed. */
export const AllRemoved: Story = {
    args: { oldText: FLOW_V6.split('\n').slice(0, 20).join('\n') + '\n', oldLabel: 'v6 (first 20 lines)', newLabel: 'empty', newText: '' },
};

/** 5,000 lines with a change every 200 lines, side by side. Kept out of the story tests ('!test'): jsdom takes far longer than a browser to draw it. */
export const FiveThousandLines: Story = {
    tags: ['!test'],
    args: {
        label: 'long-flow.yaml',
        oldLabel: 'v1',
        newLabel: 'v2',
        oldText: longFlow(5000),
        newText: longFlow(5000, true),
        defaultMode: 'split',
    },
};

const nombre = (value: number) => value.toLocaleString('fr-FR');
const ENDINGS = { lf: 'LF', crlf: 'CRLF', cr: 'CR', mixed: 'des fins de ligne mélangées', none: 'aucun saut de ligne' } as const;

/** The words the view writes itself, in French. */
const FRENCH: DiffViewLabels = {
    name: (oldLabel, newLabel, label) => (
        <>
            Modifications{label !== null && <> de {label}</>} de {oldLabel} à {newLabel}
        </>
    ),
    sides: (oldLabel, newLabel) => (
        <>
            {oldLabel} → {newLabel}
        </>
    ),
    summary: (added, removed) => `${nombre(added)} ajoutées, ${nombre(removed)} supprimées`,
    hiddenCharacters: ({ example, drawnAsText, sample, perView, perLabel }) =>
        `Ce texte contient des caractères Unicode cachés ou bidirectionnels, ou de longues suites d’espaces, qui peuvent le faire lire autrement qu’il n’est. Chacun est montré par un marqueur, comme ${example}.` +
        (drawnAsText > 0
            ? ` Au-delà des ${nombre(perView)} premiers marqueurs de la vue, ou de ${perLabel} dans un libellé, ${nombre(drawnAsText)} de plus sont écrits en clair à leur place${sample === undefined ? '' : `, comme ${sample}`}.`
            : ''),
    added: 'ajoutée',
    removed: 'supprimée',
    layout: 'Disposition',
    unified: 'Unifiée',
    split: 'Côte à côte',
    splitNeedsWidth: 'L’affichage côte à côte demande une vue plus large.',
    noChanges: 'Aucune modification.',
    onlyEndingsDiffer: (note) => <>Aucune modification. Seules les fins de ligne diffèrent : {note}</>,
    endingsDiffer: (note) => <>Les fins de ligne diffèrent : {note}</>,
    endingsDifferOn: (count, oldLabel, newLabel, ending) => (
        <>
            {nombre(count)} {count === 1 ? 'ligne finit' : 'lignes finissent'} autrement dans {oldLabel} et {newLabel}, qui utilisent toutes deux {ending}.
        </>
    ),
    endingsUse: (oldLabel, oldEnding, newLabel, newEnding) => (
        <>
            {oldLabel} utilise {oldEnding} et {newLabel} utilise {newEnding}.
        </>
    ),
    lineEnding: (ending) => ENDINGS[ending],
    approximate: 'Ce diff est approximatif : les textes étaient trop éloignés pour être comparés à temps, des lignes inchangées peuvent donc paraître supprimées puis ajoutées.',
    wordsApproximate: 'Certaines lignes modifiées sont marquées en entier : marquer leurs mots modifiés prendrait trop de temps.',
    rowsCut: (drawn, all, changedLeft) =>
        `Seules les ${nombre(drawn)} premières rangées sur ${nombre(all)} sont affichées, pour que la page reste rapide. ` +
        (changedLeft > 0 ? `${nombre(changedLeft)} lignes modifiées ne sont pas encore affichées.` : 'Toutes les lignes modifiées sont affichées.'),
    showUnchanged: (count) => `Afficher ${nombre(count)} lignes inchangées`,
    showMore: (count, unit) => `Afficher ${nombre(count)} ${unit === 'row' ? 'rangées' : 'lignes'} de plus`,
    pastEdge: (line, columns) => `La ligne ${nombre(line)} dépasse le bord droit (${nombre(columns)} colonnes)`,
    noNewline: 'Pas de saut de ligne à la fin du fichier',
    lineColumn: (side) => <>Ligne de {side}</>,
    changeColumn: 'Modification',
    codeColumn: 'Code',
};

/** In French, through `labels`: the layout switch, the folds, the notes and what a screen reader hears. */
export const InFrench: Story = {
    args: { labels: FRENCH },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await expect(canvas.getByRole('radio', { name: 'Côte à côte' })).toBeInTheDocument();
        await expect(canvas.getByRole('table', { name: 'Modifications de review-and-ship.yaml de v6 à v7' })).toBeInTheDocument();
    },
};

/** French typography's narrow no-break spaces, marked as hidden characters, under the warning in French. */
export const InFrenchWithNarrowSpaces: Story = {
    args: {
        labels: FRENCH,
        label: 'Prompt résumer-le-ticket',
        oldLabel: 'v3',
        newLabel: 'v4',
        language: undefined,
        oldText: 'Résume le ticket : le titre, le corps et les risques.\n',
        newText: 'Résume le ticket\u202F: le titre, le corps et les risques\u202F!\n',
    },
    play: async ({ canvasElement }) => {
        await expect(within(canvasElement).getByText(/^Ce texte contient des caractères Unicode cachés/)).toBeInTheDocument();
    },
};
