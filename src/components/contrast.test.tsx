import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { contrast, stateColor } from '../test-contrast';
import type { ThemeMode } from '../test-contrast';
import { renderWithAdapter } from '../test-support';
import { Input } from './input';
import { Textarea } from './textarea';
import { VersionHistory } from './versions/version-history';

// WCAG 1.4.11: the boundary of a field, and a focus indicator, need 3:1 against what is next to them.
const MODES: ThemeMode[] = ['light', 'dark'];
const NON_TEXT = 3;

const classesOf = (element: Element) => element.className.split(/\s+/);

/** The border colour of each state of a field, in a theme mode. */
function fieldBorders(classes: readonly string[], mode: ThemeMode) {
    const invalid =
        (mode === 'dark' ? stateColor(classes, 'dark:aria-invalid:', 'border') : null) ??
        stateColor(classes, 'aria-invalid:', 'border');

    return {
        rest: stateColor(classes, '', 'border'),
        focus: stateColor(classes, 'focus-visible:', 'border') ?? stateColor(classes, '', 'border'),
        invalid,
    };
}

describe('Non-text contrast', () => {
    const fields = {
        Input: () => {
            render(<Input aria-label="Title" />);

            return classesOf(screen.getByRole('textbox', { name: 'Title' }));
        },
        Textarea: () => {
            render(<Textarea aria-label="Reason" />);

            return classesOf(screen.getByRole('textbox', { name: 'Reason' }));
        },
    };

    it('gives Input and Textarea the same border in every state and theme', () => {
        const input = fields.Input();
        const textarea = fields.Textarea();

        for (const mode of MODES) {
            expect(fieldBorders(textarea, mode)).toEqual(fieldBorders(input, mode));
        }
    });

    it.each(Object.keys(fields) as (keyof typeof fields)[])(
        "gives %s's border 3:1 against the page at rest, focused and invalid, in light and dark",
        (name) => {
            const classes = fields[name]();

            for (const mode of MODES) {
                for (const [state, color] of Object.entries(fieldBorders(classes, mode))) {
                    expect(color, `${name}'s ${state} border in ${mode}`).not.toBeNull();
                    expect(
                        contrast(color as string, 'background', mode),
                        `${name}'s ${state} border (${color}) in ${mode}`,
                    ).toBeGreaterThanOrEqual(NON_TEXT);
                }
            }
        },
    );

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
            expect(contrast(color as string, 'background', mode), `the row's outline in ${mode}`).toBeGreaterThanOrEqual(
                NON_TEXT,
            );
        }
    });
});
