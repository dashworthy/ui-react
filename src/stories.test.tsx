/// <reference types="vite/client" />

import { composeStories } from '@storybook/react-vite';
import type { Meta, StoryFn } from '@storybook/react-vite';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

type StoryModule = Record<string, StoryFn> & { default: Meta };

const modules = import.meta.glob<StoryModule>('./**/*.stories.tsx', { eager: true });

afterEach(cleanup);

describe.each(Object.entries(modules))('%s', (_path, module) => {
  it.each(Object.entries(composeStories(module)))('renders %s', async (_name, Story) => {
    const { container } = render(<Story />);

    await Story.play?.({ canvasElement: container });

    expect(document.body.innerHTML).not.toBe('');
  });
});
