import { withThemeByClassName } from '@storybook/addon-themes';
import type { Preview } from '@storybook/react-vite';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { UiAdapterProvider } from '../src/adapter';
import { TooltipProvider } from '../src/components/tooltip';
import { fakeAdapter } from './fake-adapter';
import type { FakeAdapterParameters } from './fake-adapter';

import './storybook.css';

/** One fake adapter per story: a new one each render would restart every request. */
function FakeAdapterProvider({
    parameters,
    children,
}: {
    parameters: FakeAdapterParameters | undefined;
    children: ReactNode;
}) {
    const [adapter] = useState(() => fakeAdapter(parameters));

    return <UiAdapterProvider adapter={adapter}>{children}</UiAdapterProvider>;
}

const preview: Preview = {
    decorators: [
        (Story, { parameters }) => (
            <FakeAdapterProvider
                parameters={parameters.adapter as FakeAdapterParameters | undefined}
            >
                <TooltipProvider>
                    <Story />
                </TooltipProvider>
            </FakeAdapterProvider>
        ),
        withThemeByClassName({
            themes: { light: '', dark: 'dark' },
            defaultTheme: 'light',
        }),
    ],
    parameters: {
        layout: 'centered',
    },
};

export default preview;
