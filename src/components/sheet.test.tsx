import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { holdFadeOut, renderBetweenClickListeners } from '../test-support';
import { Button } from './button';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from './sheet';

// Each closing sheet stays mounted, as it slides out, until the test ends its animation.
beforeEach(() => holdFadeOut());
// Each click is a person's: React renders what its handler did before Radix's listener on the document hears it.
beforeEach(() => renderBetweenClickListeners());

describe('Sheet', () => {
    it('stays open when its trigger is pressed again as it slides out', async () => {
        const user = userEvent.setup();
        const onOpenChange = vi.fn();

        render(
            <Sheet onOpenChange={onOpenChange}>
                <SheetTrigger asChild>
                    <Button>Filters</Button>
                </SheetTrigger>
                <SheetContent>
                    <SheetTitle>Filters</SheetTitle>
                    <SheetDescription>Narrow the runs shown.</SheetDescription>
                    <SheetClose asChild>
                        <Button variant="outline">Done</Button>
                    </SheetClose>
                </SheetContent>
            </Sheet>,
        );
        const trigger = screen.getByRole('button', { name: 'Filters' });

        await user.click(trigger);
        await user.click(screen.getByRole('button', { name: 'Done' }));
        expect(screen.getByRole('dialog', { hidden: true })).toHaveAttribute('data-state', 'closed');
        await user.click(trigger);

        expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');
        expect(onOpenChange.mock.calls).toEqual([[true], [false], [true]]);
    });
});
