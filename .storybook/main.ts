import { resolve } from 'node:path';
import type { StorybookConfig } from '@storybook/react-vite';

const config: StorybookConfig = {
    stories: ['../src/**/*.stories.@(ts|tsx)'],
    addons: ['@storybook/addon-themes'],
    framework: {
        name: '@storybook/react-vite',
        options: {
            builder: { viteConfigPath: resolve(import.meta.dirname, 'vite.config.ts') },
        },
    },
};

export default config;
