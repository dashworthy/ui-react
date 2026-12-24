import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';

import { VersionCompare } from './version-compare';
import type { VersionCompareLabels, VersionCompareMode } from './version-compare';

/** Three versions of a worker file, by number; 0 is no text. */
const texts: Record<number, string> = {
    0: '',
    1: '---\nmodel: sonnet\n---\nWrite the code.\nKeep each commit small.\n',
    2: '---\nmodel: opus\n---\nWrite the code.\nWrite its tests first.\nKeep each commit small.\n',
    3: '---\nmodel: opus\n---\nWrite the code.\nWrite its tests first.\nKeep each commit small.\n',
};

const versions = [3, 2, 1].map((number) => ({
    value: number,
    label: `Version ${String(number)}`,
}));

/** The compare's words in French, as an app in another language gives them. */
const FRENCH: VersionCompareLabels = {
    from: 'Comparer depuis',
    to: 'Comparer avec',
    region: (from, to) => `Modifications : ${from} → ${to}`,
    changes: (added, removed) => `${added} ajoutées, ${removed} supprimées`,
    layout: 'Disposition',
    unified: 'Unifiée',
    split: 'Côte à côte',
    sameVersion: 'Aucune modification : c’est la même version.',
    noChanges: 'Aucune modification.',
    oldLine: 'Ancienne ligne',
    newLine: 'Nouvelle ligne',
    change: 'Modification',
    code: 'Code',
    old: 'Ancien',
    new: 'Nouveau',
    added: 'ajoutée',
    removed: 'supprimée',
    hidden: (code) => `Caractère caché ${code}`,
    holdsHidden: (version) => `${version} contient des caractères cachés.`,
};

/**
 * Version 2 with hidden characters an older save let in: a right-to-left override, a zero-width space, a tag
 * character, an escape and a C1 control. A tab is not one.
 */
const hiddenText =
    '---\nmodel: opus\n---\nWrite the code.\u202Etxt.exe\nWrite its\u200B tests\u{E0041} first.\u001B\u0085\nKeep\teach commit small.\n';

const meta = {
    title: 'Versions/VersionCompare',
    component: VersionCompare,
    args: {
        fromOptions: [...versions, { value: 0, label: 'Empty' }],
        toOptions: versions,
        from: 1,
        to: 2,
        onFromChange: fn(),
        onToChange: fn(),
        oldText: texts[1],
        newText: texts[2],
        mode: 'unified',
        onModeChange: fn(),
        className: 'w-[44rem] max-w-full',
    },
    parameters: { layout: 'padded' },
} satisfies Meta<typeof VersionCompare>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The rows of the diff's table, each as its kind and its text. */
function rowsOf(canvas: HTMLElement): string[] {
    return [...canvas.querySelectorAll('tbody tr')].map(
        (row) => `${row.getAttribute('data-kind') ?? ''} ${row.textContent}`,
    );
}

/**
 * Version 1 to version 2, unified: the header's selects name both, with the lines added and removed and the layout
 * buttons; the body shows every line, the model line removed and added with its changed word marked, and the line
 * version 2 added. Picking another From or To, or Side by side, tells the host.
 */
export const Unified: Story = {
    play: async ({ canvasElement, args }) => {
        const canvas = within(canvasElement);

        await expect(
            canvas.getByRole('region', {
                name: 'Changes from Version 1 to Version 2',
            }),
        ).toBeVisible();
        await expect(
            canvas.getByRole('combobox', { name: 'Compare from' }),
        ).toHaveValue('1');
        await expect(
            canvas.getByRole('combobox', { name: 'Compare to' }),
        ).toHaveValue('2');
        await expect(
            canvas.getByText('2 added, 1 removed'),
        ).toBeInTheDocument();
        await expect(
            canvas.getByRole('button', { name: 'Unified' }),
        ).toHaveAttribute('aria-pressed', 'true');
        await expect(rowsOf(canvasElement)).toEqual([
            'equal 11---',
            'removed 2−removedmodel: sonnet',
            'added 2+addedmodel: opus',
            'equal 33---',
            'equal 44Write the code.',
            'added 5+addedWrite its tests first.',
            'equal 56Keep each commit small.',
        ]);
        await expect(canvas.getByText('opus')).toHaveClass('underline');

        await userEvent.selectOptions(
            canvas.getByRole('combobox', { name: 'Compare from' }),
            'Empty',
        );
        await expect(args.onFromChange).toHaveBeenCalledWith(0);

        await userEvent.selectOptions(
            canvas.getByRole('combobox', { name: 'Compare to' }),
            'Version 3',
        );
        await expect(args.onToChange).toHaveBeenCalledWith(3);

        await userEvent.click(
            canvas.getByRole('button', { name: 'Side by side' }),
        );
        await expect(args.onModeChange).toHaveBeenCalledWith('split');
    },
};

/** Side by side: each removed line beside the line that replaced it, and an added line beside an empty cell. */
export const SideBySide: Story = {
    args: { mode: 'split' },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await expect(
            canvas.getByRole('button', { name: 'Side by side' }),
        ).toHaveAttribute('aria-pressed', 'true');
        await expect(rowsOf(canvasElement)).toEqual([
            ' 1---1---',
            ' 2−removedmodel: sonnet2+addedmodel: opus',
            ' 3---3---',
            ' 4Write the code.4Write the code.',
            ' 5+addedWrite its tests first.',
            ' 5Keep each commit small.6Keep each commit small.',
        ]);
    },
};

/** From Empty: the To version's whole text shows as added. */
export const FromEmpty: Story = {
    args: { from: 0, oldText: texts[0], to: 1, newText: texts[1] },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await expect(
            canvas.getByRole('combobox', { name: 'Compare from' }),
        ).toHaveValue('0');
        await expect(
            canvas.getByText('5 added, 0 removed'),
        ).toBeInTheDocument();
    },
};

/** From and To on one version: the block says so. */
export const SameVersion: Story = {
    args: { from: 2, oldText: texts[2], to: 2, newText: texts[2] },
    play: async ({ canvasElement }) => {
        await expect(
            within(canvasElement).getByText(
                'No changes: these are the same version.',
            ),
        ).toBeVisible();
    },
};

/** Two versions with the same text: no changes. */
export const NoChanges: Story = {
    args: { from: 2, oldText: texts[2], to: 3, newText: texts[3] },
    play: async ({ canvasElement }) => {
        await expect(
            within(canvasElement).getByText('No changes.'),
        ).toBeVisible();
    },
};

/** A value no option names reads as its number, so the region still names its side. */
export const UnnamedVersion: Story = {
    args: { from: 9 },
    play: async ({ canvasElement }) => {
        await expect(
            within(canvasElement).getByRole('region', {
                name: 'Changes from 9 to Version 2',
            }),
        ).toBeInTheDocument();
    },
};

/** The hidden characters a block's text holds, by their markers' names. */
function markersOf(canvas: HTMLElement): string[] {
    return [...canvas.querySelectorAll('[data-hidden-character]')].map(
        (marker) => marker.getAttribute('title') ?? '',
    );
}

/**
 * Version 2 holds hidden characters: the block says so, and draws each as a marker with its code where it sits, never
 * the character itself, so an override can't turn the text around it. A tab is drawn as it is.
 */
export const HiddenCharacters: Story = {
    args: { newText: hiddenText },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await expect(canvas.getByRole('note')).toHaveTextContent(
            "Version 2 holds hidden characters, which can make its text read differently than it shows.",
        );
        await expect(markersOf(canvasElement)).toEqual([
            'Hidden character U+202E',
            'Hidden character U+200B',
            'Hidden character U+E0041',
            'Hidden character U+001B',
            'Hidden character U+0085',
        ]);
        await expect(
            canvas.getAllByText('Hidden character U+202E')[0],
        ).toHaveClass('sr-only');
        await expect(
            canvas.getByTitle('Hidden character U+E0041'),
        ).toHaveTextContent('U+E0041Hidden character U+E0041');
        await expect(canvasElement.textContent).not.toMatch(
            /[\u202E\u200B\u{E0041}\u0085]/u,
        );
        await expect(canvasElement.textContent).toContain('Keep\teach');
    },
};

/** Side by side marks them too, in the column that holds them. */
export const HiddenCharactersSideBySide: Story = {
    args: { newText: hiddenText, mode: 'split' },
    play: async ({ canvasElement }) => {
        await expect(markersOf(canvasElement)).toHaveLength(5);
    },
};

/** One version on both sides, holding them: the block says so once, though it shows no lines. */
export const HiddenInTheSameVersion: Story = {
    args: { from: 2, oldText: hiddenText, to: 2, newText: hiddenText },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await expect(canvas.getAllByRole('note')).toHaveLength(1);
        await expect(canvas.getByRole('note')).toHaveTextContent(
            /^Version 2 holds hidden characters/,
        );
        await expect(
            canvas.getByText('No changes: these are the same version.'),
        ).toBeVisible();
    },
};

/** Both versions hold them: the block names each. */
export const HiddenInBoth: Story = {
    args: { from: 1, oldText: '\u2066hidden\u2069\n', newText: hiddenText },
    play: async ({ canvasElement }) => {
        await expect(
            within(canvasElement)
                .getAllByRole('note')
                .map((note) => note.textContent.split(' holds')[0]),
        ).toEqual(['Version 1', 'Version 2']);
    },
};

/** A host that keeps From, To and the layout. */
function Held() {
    const [from, setFrom] = useState(1);
    const [to, setTo] = useState(2);
    const [mode, setMode] = useState<VersionCompareMode>('unified');

    return (
        <VersionCompare
            fromOptions={[...versions, { value: 0, label: 'Empty' }]}
            toOptions={versions}
            from={from}
            to={to}
            onFromChange={setFrom}
            onToChange={setTo}
            oldText={texts[from]}
            newText={texts[to]}
            mode={mode}
            onModeChange={setMode}
        />
    );
}

/** Picking changes the diff the host draws. */
export const HeldByTheHost: Story = {
    render: () => <Held />,
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await userEvent.selectOptions(
            canvas.getByRole('combobox', { name: 'Compare from' }),
            'Version 2',
        );
        await userEvent.selectOptions(
            canvas.getByRole('combobox', { name: 'Compare to' }),
            'Version 3',
        );

        await expect(await canvas.findByText('No changes.')).toBeVisible();

        await userEvent.click(
            canvas.getByRole('button', { name: 'Side by side' }),
        );

        await expect(
            canvas.getByRole('button', { name: 'Side by side' }),
        ).toHaveAttribute('aria-pressed', 'true');
    },
};

/** A host's own notice, such as one that says what its app does with them. */
export const OwnHiddenNotice: Story = {
    args: {
        newText: hiddenText,
        labels: { holdsHidden: (version) => `${version} holds hidden characters. A new version can't keep them.` },
    },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await expect(canvas.getByRole('note')).toHaveTextContent("Version 2 holds hidden characters. A new version can't keep them.");
        await expect(canvas.getByRole('combobox', { name: 'Compare from' })).toBeInTheDocument();
    },
};

/** Every word in French, side by side, with a hidden character. */
export const InFrench: Story = {
    args: { labels: FRENCH, mode: 'split', newText: hiddenText },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await expect(canvas.getByRole('region', { name: 'Modifications : Version 1 → Version 2' })).toBeVisible();
        await expect(canvas.getByRole('combobox', { name: 'Comparer depuis' })).toHaveValue('1');
        await expect(canvas.getByRole('combobox', { name: 'Comparer avec' })).toHaveValue('2');
        await expect(canvas.getByRole('group', { name: 'Disposition' })).toBeVisible();
        await expect(canvas.getByRole('button', { name: 'Côte à côte' })).toHaveAttribute('aria-pressed', 'true');
        await expect(canvas.getByRole('note')).toHaveTextContent('Version 2 contient des caractères cachés.');
        await expect(canvas.getByTitle('Caractère caché U+202E')).toBeInTheDocument();
        await expect(canvas.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
            'Ancienne ligne',
            'Modification',
            'Ancien',
            'Nouvelle ligne',
            'Modification',
            'Nouveau',
        ]);
    },
};
