import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import { Button } from '../button';
import {
    FLOW_POINTER_LOG,
    FLOW_VERSIONS,
    LONG_REASON_VERSIONS,
    PROMPT_VERSIONS,
    MANY_NEWEST,
    STORY_NOW,
    manyVersions,
} from './version-fixtures';
import { VersionHistory } from './version-history';
import type { VersionHistoryLabels } from './version-history';

const slow = () => new Promise<void>((done) => setTimeout(done, 600));

const meta = {
    title: 'Versions/VersionHistory',
    component: VersionHistory,
    args: { versions: FLOW_VERSIONS, now: STORY_NOW, className: 'w-[40rem] max-w-full' },
    parameters: { layout: 'padded' },
} satisfies Meta<typeof VersionHistory>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A flow: version 3 published after a roll back, 4 and 5 drafts, with every action. */
export const Flow: Story = {
    args: {
        published: 3,
        pointerLog: FLOW_POINTER_LOG,
        onView: fn(),
        onCompare: fn(),
        onPublish: fn(slow),
        onRollback: fn(slow),
    },
};

/** A flow with no version published yet. */
export const NothingPublished: Story = {
    args: { versions: FLOW_VERSIONS.slice(0, 2), published: null, pointerLog: [], onPublish: fn(slow), onView: fn() },
};

/** A prompt: numbered versions with no published pointer and no run counts. */
export const Prompt: Story = {
    args: { heading: 'Prompt versions', versions: PROMPT_VERSIONS, onView: fn(), onCompare: fn() },
};

/** Read only: no callbacks, so no actions. */
export const ReadOnly: Story = {
    args: { published: 3, pointerLog: FLOW_POINTER_LOG },
};

export const LongReasons: Story = {
    args: { versions: LONG_REASON_VERSIONS, published: 1, onView: fn(), onPublish: fn(slow), onCompare: fn() },
};

/** Twenty versions, with more to load; each load adds ten older ones. */
export const ManyVersions: Story = {
    render: (args) => {
        const [versions, setVersions] = useState(() => manyVersions(20, MANY_NEWEST - 19));

        return (
            <VersionHistory
                {...args}
                versions={versions}
                published={45}
                onView={fn()}
                onPublish={fn(slow)}
                onRollback={fn(slow)}
                hasMore={versions.length < MANY_NEWEST}
                onLoadMore={async () => {
                    await slow();
                    setVersions((current) => [...manyVersions(10, current[0].number - 10), ...current]);
                }}
            />
        );
    },
};

/** The dates in the adapter's timezone, here New York. */
export const InNewYork: Story = {
    args: { published: 3 },
    parameters: { adapter: { timezone: 'America/New_York' } },
};

export const Empty: Story = {
    args: { versions: [], published: null, pointerLog: [] },
};

/** A publish the host refuses: the dialog keeps the reason and shows why. */
export const PublishRefused: Story = {
    args: {
        published: 3,
        onPublish: fn(() => Promise.reject(new Error('Version 5 has a route to a stage that does not exist.'))),
    },
    play: async ({ canvasElement }) => {
        await userEvent.click(within(canvasElement).getByRole('button', { name: 'Publish version 5' }));
        const dialog = await within(document.body).findByRole('dialog');

        await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Ready for the team');
        await userEvent.click(within(dialog).getByRole('button', { name: 'Publish version 5' }));
        await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('route to a stage'));
    },
};

/**
 * Someone else publishes version 5 while the dialog to publish version 4 is
 * open: Confirm refuses, as version 4 is no longer newer, and sends nothing.
 */
export const PointerMoved: Story = {
    args: { published: 3, onPublish: fn(slow), onView: fn() },
    render: (args) => {
        const [published, setPublished] = useState(args.published);

        return (
            <div className="grid gap-4">
                <VersionHistory {...args} published={published} />
                <Button variant="outline" className="justify-self-start" data-move onClick={() => setPublished(5)}>
                    Publish version 5 elsewhere
                </Button>
            </div>
        );
    },
    play: async ({ args, canvasElement }) => {
        await userEvent.click(within(canvasElement).getByRole('button', { name: 'Publish version 4' }));
        const dialog = await within(document.body).findByRole('dialog');

        await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Ready for the team');
        // As another tab would: the page behind the open dialog takes no pointer, so this presses it in code.
        canvasElement.querySelector<HTMLButtonElement>('[data-move]')?.click();
        await userEvent.click(within(dialog).getByRole('button', { name: 'Publish version 4' }));
        await waitFor(() =>
            expect(within(dialog).getByRole('alert')).toHaveTextContent(
                'Version 4 is no longer newer than the published version.',
            ),
        );
        await expect(args.onPublish).not.toHaveBeenCalled();
    },
};

/** A load the host refuses: its message shows by the button, which stays to try again. */
export const LoadMoreFails: Story = {
    args: {
        versions: FLOW_VERSIONS.slice(2),
        published: 3,
        hasMore: true,
        onView: fn(),
        onLoadMore: fn(() => Promise.reject(new Error('The server is busy. Try again in a minute.'))),
    },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await userEvent.click(canvas.getByRole('button', { name: 'Load more versions' }));
        await waitFor(() => expect(canvas.getByRole('alert')).toHaveTextContent('The server is busy'));
    },
};

/** Two versions picked to compare. */
export const Comparing: Story = {
    args: { onCompare: fn(), onView: fn() },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await userEvent.click(canvas.getByRole('checkbox', { name: 'Compare version 5' }));
        await userEvent.click(canvas.getByRole('checkbox', { name: 'Compare version 2' }));
        await expect(canvas.getByRole('button', { name: 'Compare' })).toBeEnabled();
    },
};

const ago = new Intl.RelativeTimeFormat('fr', { numeric: 'always' });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
    ['day', 86_400_000],
    ['hour', 3_600_000],
    ['minute', 60_000],
];
/** ` (avant : version 2)` after a move, or nothing for the first publish. */
const avant = (from: number | null) => (from === null ? '' : ` (avant : version ${from})`);

/** The words the history writes itself, in French. */
const FRENCH: VersionHistoryLabels = {
    noVersions: 'Aucune version pour l’instant.',
    version: (number) => `Version ${number}`,
    published: 'Publiée',
    draft: 'Brouillon',
    savedBy: (author) => <>Enregistrée par {author}</>,
    runs: (count) => (count === 0 ? 'Aucune exécution' : count === 1 ? '1 exécution' : `${count} exécutions`),
    relativeTime: (thenMs, nowMs) => {
        const past = nowMs - thenMs;
        const unit = UNITS.find(([, length]) => Math.abs(past) >= length);

        return unit === undefined ? 'à l’instant' : ago.format(-Math.trunc(past / unit[1]), unit[0]);
    },
    dateTime: (ms, timeZone) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(ms),
    compare: 'Comparer',
    compareVersion: (number) => `Comparer la version ${number}`,
    pickTwo: 'Choisissez deux versions à comparer.',
    pickedOne: (number) => `Version ${number} choisie. Choisissez-en une autre à comparer.`,
    pickedTwo: (older, newer) => `Versions ${older} et ${newer} choisies.`,
    view: 'Voir',
    viewVersion: (number) => `Voir la version ${number}`,
    publish: 'Publier',
    publishVersion: (number) => `Publier la version ${number}`,
    rollBack: 'Revenir',
    rollBackTo: (number) => `Revenir à la version ${number}`,
    becomesPublished: (number) => `La version ${number} devient la version publiée.`,
    replacesPublished: (number, from) => `La version ${number} remplace la version ${from} comme version publiée.`,
    cannotPublish: (number) => `La version ${number} ne peut plus être publiée ici.`,
    cannotRollBack: (number) => `Il n’est plus possible de revenir à la version ${number} ici.`,
    notNewer: (number) => `La version ${number} n’est plus plus récente que la version publiée.`,
    notOlder: (number) => `La version ${number} n’est plus plus ancienne que la version publiée.`,
    noneNowPublished: 'Aucune version n’est publiée à présent.',
    nowPublished: (number) => `La version publiée est à présent la version ${number}.`,
    cancel: 'Annuler',
    reason: 'Raison',
    reasonDialog: {
        close: 'Fermer',
        tooShort: (minLength, invisibleNote) =>
            (minLength > 1 ? `Donnez une raison d’au moins ${minLength} caractères.` : 'Donnez une raison.') + (invisibleNote === null ? '' : ` ${invisibleNote}`),
        invisibleNote: 'Les caractères qui ne s’affichent pas, comme les liants d’emoji, ne comptent pas.',
        failed: 'Cela n’a pas fonctionné. Réessayez.',
        working: 'En cours…',
    },
    loadMore: 'Charger plus de versions',
    loadFailed: 'Impossible de charger plus de versions. Réessayez.',
    publishingHistory: 'Historique des publications',
    nonePublished: 'Aucune version n’a été publiée.',
    publishedMove: (to, from) => `Version ${to} publiée${avant(from)}`,
    rolledBackMove: (to, from) => `Retour à la version ${to}${avant(from)}`,
    movedBy: (by) => <>par {by}</>,
};

/** In French, through `labels`: each word the history and its dialog write, dates and relative times included. */
export const InFrench: Story = {
    args: {
        labels: FRENCH,
        published: 3,
        pointerLog: FLOW_POINTER_LOG,
        onView: fn(),
        onCompare: fn(),
        onPublish: fn(slow),
        onRollback: fn(slow),
    },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);

        await expect(canvas.getByRole('region', { name: 'Historique des publications' })).toBeInTheDocument();
        await userEvent.click(canvas.getByRole('button', { name: 'Publier la version 5' }));
        const dialog = within(await within(document.body).findByRole('dialog', { name: 'Publier la version 5' }));

        await expect(dialog.getByRole('textbox', { name: 'Raison' })).toBeInTheDocument();
        await userEvent.click(dialog.getByRole('button', { name: 'Publier la version 5' }));
        await expect(dialog.getByRole('alert')).toHaveTextContent('Donnez une raison.');
    },
};
