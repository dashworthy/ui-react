import type { Decorator, Parameters } from '@storybook/react-vite';

/*
 * For the docs components' stories: each on a docs page's background, in
 * the light theme the components are drawn in, at an article's width.
 */

/** A docs story's parameters: full width, and the light theme whatever the toolbar says. */
export const docsStoryParameters: Parameters = {
    layout: 'fullscreen',
    themes: { themeOverride: 'light' },
};

/** Draws a docs story in an article column on the docs page background. */
export const docsPage: Decorator = (Story) => (
    <div className="min-h-screen bg-docs-page px-6 py-10 font-sans text-docs-ink antialiased">
        <div className="mx-auto max-w-[760px]">
            <Story />
        </div>
    </div>
);
