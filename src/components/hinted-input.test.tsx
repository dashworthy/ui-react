import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { HintedInput } from './hinted-input';

describe('HintedInput', () => {
    it('is named by its label and described by its hint', () => {
        render(<HintedInput id="name" label="Name" hint="Unique among workers." value="" onChange={() => {}} />);

        const input = screen.getByRole('textbox', { name: 'Name' });

        expect(input).toHaveAccessibleDescription('Unique among workers.');
        expect(input).toHaveAttribute('aria-invalid', 'false');
        expect(input).toBeEnabled();
    });

    it('tells the host each value as the person types, and shows what the host holds', async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();

        function Held() {
            const [value, setValue] = useState('');

            return (
                <HintedInput
                    id="name"
                    label="Name"
                    hint="Unique among workers."
                    value={value}
                    onChange={(next) => {
                        onChange(next);
                        setValue(next);
                    }}
                />
            );
        }

        render(<Held />);
        await user.type(screen.getByRole('textbox', { name: 'Name' }), 'coder');

        expect(onChange.mock.calls.map(([value]) => value)).toEqual(['c', 'co', 'cod', 'code', 'coder']);
        expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('coder');
    });

    it('is marked invalid and described by its hint and its error when refused', () => {
        render(<HintedInput id="name" label="Name" hint="Unique among workers." value="coder" onChange={() => {}} error="The name has already been taken." />);

        const input = screen.getByRole('textbox', { name: 'Name' });

        expect(input).toHaveAttribute('aria-invalid', 'true');
        expect(input).toHaveAccessibleDescription('Unique among workers. The name has already been taken.');
    });

    it('waits while busy, and holds at most its maxLength', () => {
        render(<HintedInput id="reason" label="Reason" hint="Why." value="First cut" onChange={() => {}} disabled maxLength={1000} />);

        const input = screen.getByRole('textbox', { name: 'Reason' });

        expect(input).toBeDisabled();
        expect(input).toHaveAttribute('maxlength', '1000');
    });
});
