import { composeStory } from '@storybook/react-vite';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { cleanup, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { userEvent, within } from 'storybook/test';
import { afterEach, expect, it, vi } from 'vitest';

import { renderStory } from './test-support';

function Counter() {
    const [count, setCount] = useState(0);

    return (
        <button type="button" onClick={() => setCount((value) => value + 1)}>
            Clicked {count}
        </button>
    );
}

/** Says Saved a moment after its button is clicked, as a form that waits on its request does. */
function SaveButton() {
    const [saved, setSaved] = useState(false);

    return (
        <button type="button" onClick={() => setTimeout(() => setSaved(true), 20)}>
            {saved ? 'Saved' : 'Save'}
        </button>
    );
}

/** Says done once a promise it starts on mount resolves: an update in a microtask after mount. */
function Loader() {
    const [text, setText] = useState('loading');

    useEffect(() => {
        void Promise.resolve().then(() => setText('done'));
    }, []);

    return <p>{text}</p>;
}

/** Says done once a zero-delay timer it starts on mount fires: an update in a timer after mount. */
function TimerLoader() {
    const [text, setText] = useState('loading');

    useEffect(() => {
        const timer = setTimeout(() => setText('done'), 0);

        return () => clearTimeout(timer);
    }, []);

    return <p>{text}</p>;
}

/** Loads its rows in a zero-delay timer on mount, then selects the first in an effect: an update that causes another. */
function TimerChain() {
    const [rows, setRows] = useState<string[] | null>(null);
    const [selected, setSelected] = useState('none');

    useEffect(() => {
        const timer = setTimeout(() => setRows(['a', 'b']), 0);

        return () => clearTimeout(timer);
    }, []);

    useEffect(() => {
        if (rows) {
            setSelected(rows[0]);
        }
    }, [rows]);

    return <p>{selected}</p>;
}

const meta = { title: 'Test/Counter', component: Counter } satisfies Meta<typeof Counter>;

/** A play function that updates the story's state through the DOM, as a story that opens a row or focuses a link does. */
const ClickedOnce: StoryObj<typeof meta> = {
    play: async ({ canvasElement }) => {
        canvasElement.querySelector('button')?.click();
    },
};

afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
});

it("runs a story's play function without an act warning when it updates state", async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    await renderStory(composeStory(ClickedOnce, meta));

    expect(screen.getByRole('button')).toHaveTextContent('Clicked 1');
    expect(error).not.toHaveBeenCalled();
});

it('lets a play function wait for a later update', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const saveMeta = { title: 'Test/SaveButton', component: SaveButton } satisfies Meta<typeof SaveButton>;
    const SavedLater: StoryObj<typeof saveMeta> = {
        play: async ({ canvasElement }) => {
            const canvas = within(canvasElement);

            await userEvent.click(canvas.getByRole('button'));
            await canvas.findByText('Saved');
        },
    };

    await renderStory(composeStory(SavedLater, saveMeta));

    expect(screen.getByRole('button')).toHaveTextContent('Saved');
    expect(error).not.toHaveBeenCalled();
});

it('renders a story with no play that updates after mount without an act warning', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    await renderStory(composeStory({}, { title: 'Test/Loader', component: Loader }));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.getByRole('paragraph')).toHaveTextContent('done');
    expect(error).not.toHaveBeenCalled();
});

it('renders a story with no play that updates in a timer after mount without an act warning', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    await renderStory(composeStory({}, { title: 'Test/TimerLoader', component: TimerLoader }));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(screen.getByRole('paragraph')).toHaveTextContent('done');
    expect(error).not.toHaveBeenCalled();
});

it('renders a story with no play whose timer update causes another without an act warning', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    await renderStory(composeStory({}, { title: 'Test/TimerChain', component: TimerChain }));
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(screen.getByRole('paragraph')).toHaveTextContent('a');
    expect(error).not.toHaveBeenCalled();
});

it('renders a story with no play under fake timers', async () => {
    vi.useFakeTimers();

    try {
        await renderStory(composeStory({}, meta));
    } finally {
        vi.useRealTimers();
    }

    expect(screen.getByRole('button')).toHaveTextContent('Clicked 0');
}, 3000);
