/// <reference types="vite/client" />

import { composeStories } from '@storybook/react-vite';
import type { Meta, StoryFn } from '@storybook/react-vite';
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { renderStory } from './test-support';

type StoryModule = Record<string, StoryFn> & { default: Meta };

// Every stories module Storybook loads: .storybook/main.ts takes ../src/**/*.stories.@(ts|tsx).
const modules = import.meta.glob<StoryModule>('./**/*.stories.{ts,tsx}', { eager: true });

afterEach(cleanup);

/** A module's stories, but those tagged `!test`, which Storybook's own test runner leaves out too. */
const testedStories = (module: StoryModule) =>
  Object.entries(composeStories(module)).filter(([, Story]) => Story.tags.includes('test'));

describe.each(Object.entries(modules))('%s', (_path, module) => {
  it.each(testedStories(module))('renders %s', async (_name, Story) => {
    await renderStory(Story);

    expect(document.body.innerHTML).not.toBe('');
  });
});
