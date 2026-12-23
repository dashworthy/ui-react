/// <reference types="vite/client" />

import { composeStories } from '@storybook/react-vite';
import type { Meta, StoryFn } from '@storybook/react-vite';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

type StoryModule = Record<string, StoryFn> & { default: Meta };

const modules = import.meta.glob<StoryModule>('./**/*.stories.tsx', { eager: true });

afterEach(cleanup);

/** A module's stories, but those tagged `!test`, which Storybook's own test runner leaves out too. */
const testedStories = (module: StoryModule) =>
  Object.entries(composeStories(module)).filter(([, Story]) => Story.tags.includes('test'));

describe.each(Object.entries(modules))('%s', (_path, module) => {
  it.each(testedStories(module))('renders %s', async (_name, Story) => {
    const { container } = render(<Story />);

    await Story.play?.({ canvasElement: container });

    expect(document.body.innerHTML).not.toBe('');
  });
});
