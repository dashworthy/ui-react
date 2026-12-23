import * as ToggleGroupPrimitive from '@radix-ui/react-toggle-group';
import type { FocusStep } from '../../lib/docs/shadow-focus';
import { CONTROL_FOCUS } from '../../lib/grid/control-styles';
import { enterInShadow, moveInShadow } from '../../lib/grid/shadow-keys';
import type { GridQuickFilter } from '../../lib/grid/types';

/** The keys that move between chips, as Radix's toggle group takes them: either arrow way, and going round. */
const CHIP_STEPS: Partial<Record<string, FocusStep>> = {
    ArrowRight: 'next',
    ArrowDown: 'next',
    ArrowLeft: 'previous',
    ArrowUp: 'previous',
    Home: 'first',
    End: 'last',
};

const CHIP = '[data-quick-filter-chip]:not([disabled])';

export type GridQuickFilterChipsProps = {
    quickFilter: GridQuickFilter;
    /** The index of the option pressed, or null when the field's filter is one no option names. */
    pressed: number | null;
    /** Picks the option at an index. */
    onPick: (index: number) => void;
};

/**
 * A quick filter's chips: a group of toggle buttons named by the quick
 * filter's label, one pressed at a time (aria-pressed), with no counts. The
 * group is one Tab stop, on the pressed chip, and the arrow keys, Home and
 * End move between chips, in a shadow root too. Pressing the pressed chip
 * lets it go, back to the option with no filter (such as All), when there is
 * one.
 */
export function GridQuickFilterChips({ quickFilter, pressed, onPick }: GridQuickFilterChipsProps) {
    const clearing = quickFilter.options.findIndex((option) => option.filter === null);
    const current = pressed === null ? null : String(pressed);

    return (
        <ToggleGroupPrimitive.Root
            // Radix's single type draws radios (aria-checked); toggle buttons, held to one pressed, say aria-pressed.
            type="multiple"
            aria-label={quickFilter.label}
            value={current === null ? [] : [current]}
            onValueChange={(next) => {
                const added = next.find((value) => value !== current);

                if (added !== undefined) {
                    onPick(Number(added));
                } else if (clearing !== -1 && pressed !== clearing) {
                    onPick(clearing);
                }
            }}
            onKeyDownCapture={(event) => moveInShadow(event, CHIP_STEPS, CHIP, true)}
            onFocus={(event) =>
                enterInShadow(
                    event,
                    (group) =>
                        group.querySelector<HTMLElement>(`${CHIP}[data-state="on"]`) ?? group.querySelector<HTMLElement>(CHIP),
                )
            }
            className="flex min-w-0 flex-wrap items-center gap-1"
        >
            {quickFilter.options.map((option, index) => (
                <ToggleGroupPrimitive.Item
                    key={index}
                    value={String(index)}
                    data-quick-filter-chip=""
                    className={`inline-flex h-8 max-w-48 items-center rounded-md border-solid [border-width:1px] border-control bg-background px-3 text-sm font-medium text-foreground data-[state=off]:hover:bg-muted data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground ${CONTROL_FOCUS}`}
                >
                    <span className="truncate">{option.label}</span>
                </ToggleGroupPrimitive.Item>
            ))}
        </ToggleGroupPrimitive.Root>
    );
}
