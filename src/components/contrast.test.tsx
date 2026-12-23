import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OTPInputContext } from 'input-otp';
import { describe, expect, it } from 'vitest';
import { modeColor, over, paint, ratio, stateColor } from '../test-contrast';
import type { Rgb, ThemeMode } from '../test-contrast';
import { renderWithAdapter } from '../test-support';
import { Checkbox } from './checkbox';
import { DateRangeFilter } from './grid/floating-filter-sidebar';
import { FilterValueInput } from './grid/filter-value-input';
import { Input } from './input';
import { InputOTP, InputOTPGroup, InputOTPSlot } from './input-otp';
import { Select, SelectTrigger, SelectValue } from './select';
import { SidebarInput } from './sidebar';
import { Textarea } from './textarea';
import { VersionHistory } from './versions/version-history';

// WCAG 1.4.11: a control's boundary, and a focus indicator, need 3:1 against what is next to them.
const MODES: ThemeMode[] = ['light', 'dark'];
const NON_TEXT = 3;
const TEXT = 4.5;
// The OTP slot is no form element: it is disabled through its container, which holds the disabled input.
const OTP_DISABLED = '[[data-input-otp-container]:has(input:disabled)_&]:';
// A field with the readonly attribute; `read-only:` would also fill a file input, which is never editable.
const READ_ONLY = '[&[readonly]]:';

const classesOf = (element: Element) => element.className.split(/\s+/);
const page = (mode: ThemeMode) => paint('background', mode).rgb;

/** The first colour the classes set for a property, trying each variant in turn, then the plain one. */
function first(classes: readonly string[], variants: readonly string[], property: string, mode: ThemeMode) {
    for (const variant of [...variants, '']) {
        const name = modeColor(classes, variant, property, mode);

        if (name !== null) {
            return name;
        }
    }

    return null;
}

/** The opacity a state's class sets on the element, or on the container that dims it. */
function opacity(classes: readonly string[], variants: readonly string[]) {
    for (const variant of variants) {
        const found = classes.find((name) => name.startsWith(`${variant}opacity-`));

        if (found !== undefined) {
            return Number(found.slice(`${variant}opacity-`.length)) / 100;
        }
    }

    return 1;
}

/** A control's border and fill as drawn in one state, laid over the page. */
function drawn(classes: readonly string[], variants: readonly string[], mode: ThemeMode, dimmers: readonly string[] = []) {
    const behind = page(mode);
    const borderName = first(classes, variants, 'border', mode);

    if (borderName === null) {
        throw new Error(`No border colour for ${variants.join(' ') || 'rest'} in ${mode}.`);
    }

    const fillName = first(classes, variants, 'bg', mode);
    const fill = fillName === null ? null : paint(fillName, mode);
    const border = paint(borderName, mode);
    const filled: Rgb = fill === null ? behind : over(fill.rgb, fill.alpha, behind);
    const alpha = opacity([...classes, ...dimmers], variants);

    return {
        borderName,
        fillName,
        border: over(over(border.rgb, border.alpha, filled), alpha, behind),
        fill: over(filled, alpha, behind),
    };
}

/** Expects a state's border to reach 3:1 against the page and against the control's own fill. */
function expectBoundary(label: string, classes: readonly string[], variants: readonly string[], dimmers: readonly string[] = []) {
    for (const mode of MODES) {
        const state = drawn(classes, variants, mode, dimmers);
        const against = `${label} (${state.borderName} on ${state.fillName ?? 'the page'}) in ${mode}`;

        expect(ratio(state.border, page(mode)), `${against}, against the page`).toBeGreaterThanOrEqual(NON_TEXT);
        expect(ratio(state.border, state.fill), `${against}, against its fill`).toBeGreaterThanOrEqual(NON_TEXT);
    }
}

/** Expects a focused invalid control to draw a solid ring with 3:1 against the page. */
function expectFocusedInvalidRing(label: string, classes: readonly string[]) {
    expect(classes.some((name) => /^focus-visible:ring-(\[\d+px\]|\d)/.test(name)), `${label}'s focus ring width`).toBe(true);

    for (const mode of MODES) {
        const ring = modeColor(classes, 'aria-invalid:focus-visible:', 'ring', mode);

        expect(ring, `${label}'s focused invalid ring in ${mode}`).not.toBeNull();

        const { rgb, alpha } = paint(ring as string, mode);

        expect(alpha, `${label}'s focused invalid ring (${ring}) in ${mode} is solid`).toBe(1);
        expect(ratio(rgb, page(mode)), `${label}'s focused invalid ring (${ring}) in ${mode}`).toBeGreaterThanOrEqual(NON_TEXT);
    }
}

const FIELDS = {
    Input: () => {
        render(<Input aria-label="Title" />);

        return screen.getByRole('textbox', { name: 'Title' });
    },
    Textarea: () => {
        render(<Textarea aria-label="Reason" />);

        return screen.getByRole('textbox', { name: 'Reason' });
    },
    SidebarInput: () => {
        render(<SidebarInput aria-label="Search" />);

        return screen.getByRole('textbox', { name: 'Search' });
    },
};

const CONTROLS = {
    ...FIELDS,
    SelectTrigger: () => {
        render(
            <Select>
                <SelectTrigger aria-label="Kind">
                    <SelectValue placeholder="Kind" />
                </SelectTrigger>
            </Select>,
        );

        return screen.getByRole('combobox', { name: 'Kind' });
    },
    Checkbox: () => {
        render(<Checkbox aria-label="Pick" />);

        return screen.getByRole('checkbox', { name: 'Pick' });
    },
};

type ControlName = keyof typeof CONTROLS;

/** The colour names of a control's states, to compare one control with another. */
function stateNames(classes: readonly string[], mode: ThemeMode) {
    return {
        rest: first(classes, [], 'border', mode),
        focus: first(classes, ['focus-visible:'], 'border', mode),
        invalid: first(classes, ['aria-invalid:'], 'border', mode),
        focusedInvalidRing: modeColor(classes, 'aria-invalid:focus-visible:', 'ring', mode),
        disabledBorder: first(classes, ['disabled:'], 'border', mode),
        disabledFill: first(classes, ['disabled:'], 'bg', mode),
    };
}

describe('Non-text contrast', () => {
    it.each(Object.keys(CONTROLS) as ControlName[])(
        "gives %s's border 3:1 at rest, focused, invalid and disabled, and a solid ring when focused and invalid, in light and dark",
        (name) => {
            const classes = classesOf(CONTROLS[name]());

            expectBoundary(`${name} at rest`, classes, []);
            expectBoundary(`${name} focused`, classes, ['focus-visible:']);
            expectBoundary(`${name} invalid`, classes, ['aria-invalid:']);
            // The invalid border comes after the focus border in the CSS, so a focused invalid control keeps it.
            expectBoundary(`${name} focused and invalid`, classes, ['aria-invalid:']);
            expectFocusedInvalidRing(name, classes);
            expectBoundary(`${name} disabled`, classes, ['disabled:']);
        },
    );

    it('draws every control with the same border in each state, in light and dark', () => {
        const names = (Object.keys(CONTROLS) as ControlName[]).map((name) => {
            const classes = classesOf(CONTROLS[name]());

            cleanup();

            return { name, light: stateNames(classes, 'light'), dark: stateNames(classes, 'dark') };
        });

        for (const { name, light, dark } of names.slice(1)) {
            expect({ name, light, dark }).toEqual({ name, light: names[0].light, dark: names[0].dark });
        }
    });

    it.each(Object.keys(FIELDS) as (keyof typeof FIELDS)[])(
        'fills %s when it is read-only, keeping its text readable and its border 3:1',
        (name) => {
            const classes = classesOf(FIELDS[name]());

            for (const mode of MODES) {
                const fill = modeColor(classes, READ_ONLY, 'bg', mode);

                expect(fill, `${name}'s read-only fill in ${mode}`).not.toBeNull();
                expect(
                    ratio(paint('foreground', mode).rgb, over(paint(fill as string, mode).rgb, paint(fill as string, mode).alpha, page(mode))),
                    `${name}'s text on its read-only fill in ${mode}`,
                ).toBeGreaterThanOrEqual(TEXT);
            }

            expectBoundary(`${name} read-only`, classes, [READ_ONLY]);
        },
    );

    it("gives an InputOTP slot's border 3:1 at rest and disabled, in light and dark", () => {
        const { container } = render(
            <InputOTP maxLength={2} disabled>
                <InputOTPGroup>
                    <InputOTPSlot index={0} />
                    <InputOTPSlot index={1} />
                </InputOTPGroup>
            </InputOTP>,
        );

        const slot = container.querySelector('[data-slot="input-otp-slot"]');
        const box = container.querySelector('[data-input-otp-container]');

        expect(slot, 'the OTP slot').not.toBeNull();

        const classes = classesOf(slot as Element);
        // The container dims what it holds when its input is disabled.
        const dimmers = classesOf(box as Element).map((name) => name.replace(/^has-\[:disabled\]:/, OTP_DISABLED));

        expectBoundary('An OTP slot at rest', classes, []);
        expectBoundary('An OTP slot disabled', classes, [OTP_DISABLED], dimmers);

        const input = classesOf(CONTROLS.Input());

        for (const mode of MODES) {
            expect(first(classes, [], 'border', mode), `the OTP slot's border in ${mode}`).toBe(
                stateNames(input, mode).rest,
            );
        }
    });

    it('gives the compare checkboxes 3:1, unpicked and enabled, and unpicked and disabled once two are picked', async () => {
        const user = userEvent.setup({ delay: null });

        renderWithAdapter(
            <VersionHistory
                versions={[1, 2, 3].map((number) => ({ number, author: 'Ann', savedAt: '2026-12-20T10:00:00Z', reason: '' }))}
                onCompare={() => {}}
                now={new Date(Date.UTC(2026, 11, 22, 15))}
            />,
        );

        expectBoundary('An unpicked compare checkbox', classesOf(screen.getByRole('checkbox', { name: 'Compare version 1' })), []);

        await user.click(screen.getByRole('checkbox', { name: 'Compare version 3' }));
        await user.click(screen.getByRole('checkbox', { name: 'Compare version 2' }));
        const blocked = screen.getByRole('checkbox', { name: 'Compare version 1' });

        expect(blocked).toBeDisabled();
        expectBoundary('A disabled compare checkbox', classesOf(blocked), ['disabled:']);
    });

    it.each([false, true])(
        "draws a grid filter row's Select and Input with one border that reaches 3:1 (row disabled: %s)",
        (disabled) => {
            render(<FilterValueInput type="floating" raw="" disabled={disabled} onChange={() => {}} onSubmit={() => {}} />);

            const select = classesOf(screen.getByRole('combobox', { name: 'Date kind' }));
            const input = classesOf(screen.getByLabelText('Filter value'));
            const variants = disabled ? ['disabled:'] : [];

            for (const mode of MODES) {
                expect(first(select, variants, 'border', mode), `the row's borders in ${mode}`).toBe(
                    first(input, variants, 'border', mode),
                );
            }

            expectBoundary("A filter row's Select", select, variants);
            expectBoundary("A filter row's Input", input, variants);
        },
    );

    it("draws a filter set's date range trigger with the filter row's border, at 3:1, in light and dark", () => {
        const select = classesOf(CONTROLS.SelectTrigger());

        render(
            <DateRangeFilter
                filter={{ field: 'floating_filter_Created At', header: 'Created At', type: 'date_range', meta: {} }}
                value={{}}
                timeZone="UTC"
                onChange={() => {}}
            />,
        );

        // A field, not a button: full width, an icon and its value, beside the rows' Selects and Inputs.
        const trigger = classesOf(screen.getByRole('button', { name: 'Any date' }));

        for (const mode of MODES) {
            expect(first(trigger, [], 'border', mode), `the date range's border in ${mode}`).toBe(
                stateNames(select, mode).rest,
            );
        }

        expectBoundary('The date range trigger', trigger, []);

        for (const mode of MODES) {
            expect(first(trigger, ['focus-visible:'], 'border', mode), `the date range's focused border in ${mode}`).toBe(
                stateNames(select, mode).focus,
            );
        }

        expectBoundary('The date range trigger focused', trigger, ['focus-visible:']);
    });

    it("marks an InputOTP's active slot with a solid indicator of 3:1 that differs from the resting border", () => {
        const slot = (char: string, isActive: boolean) => ({ char, isActive, hasFakeCaret: false, placeholderChar: null });
        const { container } = render(
            <OTPInputContext.Provider value={{ slots: [slot('1', true), slot('2', false)], isFocused: true, isHovering: false }}>
                <InputOTPSlot index={0} />
                <InputOTPSlot index={1} />
            </OTPInputContext.Provider>,
        );

        const [active, resting] = [...container.querySelectorAll('[data-slot="input-otp-slot"]')].map(classesOf);
        // A ring draws only with a width; its colour alone is not an indicator.
        const hasRing = active.some((name) => /^ring-(\[\d+px\]|\d)$/.test(name));

        for (const mode of MODES) {
            const rest = first(resting, [], 'border', mode);
            const colours = [first(active, [], 'border', mode), hasRing ? modeColor(active, '', 'ring', mode) : null];
            const indicators = colours.filter((name): name is string => {
                if (name === null || name === rest) {
                    return false;
                }

                const { rgb, alpha } = paint(name, mode);

                return alpha === 1 && ratio(rgb, page(mode)) >= NON_TEXT;
            });

            expect(indicators, `the active slot's indicators (${colours.join(', ')}) against ${rest} in ${mode}`).not.toEqual([]);
        }
    });

    it("draws a version row's focus as a solid outline with 3:1 against the page, in light and dark", () => {
        renderWithAdapter(
            <VersionHistory
                versions={[{ number: 1, author: 'Ann', savedAt: '2026-12-20T10:00:00Z', reason: 'First draft' }]}
                now={new Date(Date.UTC(2026, 11, 22, 15))}
            />,
        );

        const row = within(screen.getByRole('list', { name: 'Versions' })).getByRole('listitem');
        const classes = classesOf(row);
        const color = stateColor(classes, 'focus-visible:', 'outline');

        expect(color, "the row's focus-visible outline colour").not.toBeNull();
        expect(classes).toContain('focus-visible:outline-2');
        // `outline-none` sets the outline style to none, which a width alone does not undo.
        expect(classes).not.toContain('outline-none');

        for (const mode of MODES) {
            expect(ratio(paint(color as string, mode).rgb, page(mode)), `the row's outline in ${mode}`).toBeGreaterThanOrEqual(
                NON_TEXT,
            );
        }
    });
});
