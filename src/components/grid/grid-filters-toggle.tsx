import { SlidersHorizontal } from 'lucide-react';
import { ToolbarIconButton } from '../toolbar';

/**
 * Floating-filters visibility toggle, composable into a Toolbar slot. With
 * filters set it shows their count, so a closed panel still says the rows
 * are filtered; the count is in its accessible name too.
 */
export function GridFiltersToggle({
    active,
    activeCount = 0,
    onToggle,
}: {
    active: boolean;
    activeCount?: number;
    onToggle: () => void;
}) {
    return (
        <ToolbarIconButton
            label={
                activeCount > 0 ? `Filters, ${activeCount} active` : 'Filters'
            }
            icon={
                <>
                    <SlidersHorizontal className="size-4" />
                    {activeCount > 0 && (
                        <span
                            aria-hidden="true"
                            className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-medium text-primary-foreground tabular-nums"
                        >
                            {activeCount}
                        </span>
                    )}
                </>
            }
            active={active}
            onClick={onToggle}
        />
    );
}
