import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OTPInputContext } from 'input-otp';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { modeColor, over, paint, ratio, stateColor } from '../test-contrast';
import type { Rgb, ThemeMode } from '../test-contrast';
import { renderWithAdapter } from '../test-support';
import { Checkbox } from './checkbox';
import { FilterOperator } from '../headless';
import { DateRangeFilter } from './grid/floating-filter-sidebar';
import { FilterValueInput } from './grid/filter-value-input';
import { GridQuickFilterChips } from './grid/grid-quick-filter';
import { GridRowMenu } from './grid/grid-row-menu';
import { GridSearchInput } from './grid/grid-search';
import { schemaToColumnDefs } from '../lib/grid/schema-to-column-defs';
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

/*
 * The grid's quick search, chips and row ⋯ button sit on the page, on the
 * toolbar (muted/50) and on a row, striped (muted/40), hovered (muted/70) or
 * selected (muted). A focus outline, a control's boundary and an icon need
 * 3:1 against each, in light and dark.
 */
const GRID_SURFACES = ['background', 'muted/50', 'muted/40', 'muted/70', 'muted'];

/** A surface as drawn on the page. */
function surface(name: string, mode: ThemeMode): Rgb {
    const { rgb, alpha } = paint(name, mode);

    return over(rgb, alpha, page(mode));
}

/** A solid colour's contrast against each grid surface below `minimum`, as `colour on surface in mode: ratio`. */
function belowOnSurfaces(color: string, minimum: number, surfaces: readonly string[] = GRID_SURFACES): string[] {
    return MODES.flatMap((mode) => {
        const { rgb, alpha } = paint(color, mode);

        return surfaces
            .map((name): [string, number] => [name, ratio(alpha === 1 ? rgb : over(rgb, alpha, surface(name, mode)), surface(name, mode))])
            .filter(([, value]) => value < minimum)
            .map(([name, value]) => `${color} on ${name} in ${mode}: ${value.toFixed(2)}`);
    });
}

/** The grid's quick search (with text, so its clear button shows), two chips (the second pressed) and a row's ⋯ button. */
function gridControls() {
    render(
        <>
            <GridSearchInput label="Search" value="ada" onSearch={() => {}} />
            <GridQuickFilterChips
                quickFilter={{
                    label: 'Status',
                    field: 'column_status',
                    options: [
                        { label: 'All', filter: null },
                        { label: 'Active', filter: { operator: FilterOperator.In, value: ['active'] } },
                    ],
                }}
                pressed={1}
                onPick={() => {}}
            />
            <GridRowMenu row={{}} label="Ada" items={() => [{ label: 'Rename', run: () => {} }]} />
        </>,
    );

    return {
        'search box': screen.getByRole('searchbox', { name: 'Search' }),
        'clear button': screen.getByRole('button', { name: 'Clear search' }),
        'unpressed chip': screen.getByRole('button', { name: 'All' }),
        'pressed chip': screen.getByRole('button', { name: 'Active' }),
        'row ⋯ button': screen.getByRole('button', { name: 'Actions for Ada' }),
    };
}

type GridControlName = keyof ReturnType<typeof gridControls>;

describe("The grid's quick search, quick filter and row menu", () => {
    it.each(['search box', 'clear button', 'unpressed chip', 'pressed chip', 'row ⋯ button'] as GridControlName[])(
        "draws the %s's focus as a solid 2px outline, at 3:1 on the page, the toolbar and each row, in light and dark",
        (name) => {
            const classes = classesOf(gridControls()[name]);
            const color = stateColor(classes, 'focus-visible:', 'outline');

            expect(classes).toContain('focus-visible:outline-solid');
            expect(classes).toContain('focus-visible:[outline-width:2px]');
            // A ring or outline-2 reads Tailwind variables a shadow root never sets.
            expect(classes.filter((token) => /(^|:)(ring(-.+)?|outline-\d+)$/.test(token))).toEqual([]);
            expect(color, `the ${name}'s focus outline colour`).not.toBeNull();
            expect(belowOnSurfaces(color as string, NON_TEXT)).toEqual([]);
        },
    );

    it("gives the search box's and an unpressed chip's border 3:1 on the page and the toolbar, in light and dark", () => {
        const controls = gridControls();

        for (const name of ['search box', 'unpressed chip'] as const) {
            const classes = classesOf(controls[name]);
            const border = stateColor(classes, '', 'border');

            expect(classes).toContain('border-solid');
            expect(border, `the ${name}'s border`).not.toBeNull();
            expect(belowOnSurfaces(border as string, NON_TEXT, ['background', 'muted/50'])).toEqual([]);
        }
    });

    it('fills a pressed chip at 3:1 on the page and the toolbar, with its text at 4.5:1 on that fill, in light and dark', () => {
        const classes = classesOf(gridControls()['pressed chip']);
        const fill = stateColor(classes, 'data-[state=on]:', 'bg');
        const text = stateColor(classes, 'data-[state=on]:', 'text');

        expect(fill).not.toBeNull();
        expect(belowOnSurfaces(fill as string, NON_TEXT, ['background', 'muted/50'])).toEqual([]);
        expect(belowOnSurfaces(text as string, TEXT, [fill as string])).toEqual([]);
    });

    it("draws the row's ⋯ icon at 3:1 on each row, in light and dark", () => {
        const classes = classesOf(gridControls()['row ⋯ button']);

        expect(belowOnSurfaces(stateColor(classes, '', 'text') as string, NON_TEXT)).toEqual([]);
    });

    it("outlines a menu's highlighted item at 3:1 on its own fill and on the menu, in light and dark", async () => {
        const { 'row ⋯ button': button } = gridControls();

        await userEvent.click(button);

        const classes = classesOf(await screen.findByRole('menuitem', { name: 'Rename' }));
        const outline = stateColor(classes, 'data-[highlighted]:', 'outline');
        const fill = stateColor(classes, 'data-[highlighted]:', 'bg');

        expect(classes).toContain('data-[highlighted]:outline-solid');
        expect(classes).toContain('data-[highlighted]:[outline-width:2px]');
        expect(belowOnSurfaces(outline as string, NON_TEXT, [fill as string, 'popover'])).toEqual([]);
    });

    it("draws a column's empty text at 4.5:1 on each row, in light and dark", () => {
        const [column] = schemaToColumnDefs({
            visualization_key: 'grids.prices',
            columns: [
                {
                    field: 'column_price',
                    header: 'Price',
                    type: 'number',
                    pin: 'none',
                    is_row_key: false,
                    is_sortable: false,
                    is_filterable: false,
                    is_hidden: false,
                    meta: { empty_text: 'No price' },
                },
            ],
            floating_filters: [],
            default_sorts: [],
        });
        const cell = column.cell as (context: { getValue: () => unknown }) => ReactNode;

        render(<>{cell({ getValue: () => null })}</>);

        const text = stateColor(classesOf(screen.getByText('No price')), '', 'text');

        expect(text).not.toBeNull();
        expect(belowOnSurfaces(text as string, TEXT)).toEqual([]);
    });

    it("outlines a disabled item as any other, undimmed, and draws its reason's tooltip text at 4.5:1 on its fill, in light and dark", async () => {
        render(
            <GridRowMenu
                row={{}}
                label="Ada"
                items={() => [{ label: 'Rename', disabled: true, disabledReason: 'Owners only', run: () => {} }]}
            />,
        );

        await userEvent.click(screen.getByRole('button', { name: 'Actions for Ada' }));

        const item = await screen.findByRole('menuitem', { name: 'Rename' });
        const classes = classesOf(item);
        const outline = stateColor(classes, 'data-[highlighted]:', 'outline');
        const fill = stateColor(classes, 'data-[highlighted]:', 'bg');

        expect(classes).toContain('data-[highlighted]:outline-solid');
        // Opacity would dim the focus outline with the words.
        expect(classes.filter((token) => /(^|:)opacity-/.test(token))).toEqual([]);
        expect(belowOnSurfaces(outline as string, NON_TEXT, [fill as string, 'popover'])).toEqual([]);

        await userEvent.hover(item);

        await screen.findByRole('tooltip');

        const tooltip = classesOf(document.querySelector('[data-slot="row-menu-reason"]') as HTMLElement);
        const tooltipFill = stateColor(tooltip, '', 'bg');

        expect(tooltipFill).not.toBeNull();
        expect(belowOnSurfaces(stateColor(tooltip, '', 'text') as string, TEXT, [tooltipFill as string])).toEqual([]);
    });
});
