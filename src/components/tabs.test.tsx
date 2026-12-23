import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs';

describe('Tabs', () => {
    it('rings a panel that has keyboard focus, as its tabs are', () => {
        render(
            <Tabs defaultValue="one">
                <TabsList>
                    <TabsTrigger value="one">One</TabsTrigger>
                    <TabsTrigger value="two">Two</TabsTrigger>
                </TabsList>
                <TabsContent value="one">The first panel</TabsContent>
                <TabsContent value="two">The second panel</TabsContent>
            </Tabs>,
        );

        const panel = screen.getByRole('tabpanel');

        // Radix lets Tab reach a panel; it must show where focus is (WCAG 2.4.7).
        expect(panel).toHaveAttribute('tabindex', '0');
        expect(panel).toHaveClass('focus-visible:ring-[3px]', 'focus-visible:ring-ring/50');
    });
});
