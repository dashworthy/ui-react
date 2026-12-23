import { Calendar as CalendarIcon, X } from 'lucide-react';
import { useId, useState } from 'react';
import type { DateRange } from 'react-day-picker';
import {
    activeRangeCount,
    DATE_RANGE_PRESETS,
    datesOn,
    formatIsoDate,
    formatRangeLabel,
    hasRangeValue,
    matchingPreset,
    parseIsoDate,
    presetRange,
} from '../../lib/grid/floating-range-format';
import type { FloatingRangeValue } from '../../lib/grid/floating-range-format';
import type { FloatingFilterSchema } from '../../lib/grid/types';
import { cn } from '../../lib/utils';
import { useUiAdapter } from '../../adapter';
import { todayIn } from '../../lib/widgets/chart-days';
import { Popover, PopoverContent, PopoverTrigger } from '../popover';
import { Calendar } from '../calendar';
import { Button } from '../button';

export type { FloatingRangeValue } from '../../lib/grid/floating-range-format';

type FloatingFilterSidebarProps = {
    floatingFilters: FloatingFilterSchema[];
    values: Record<string, FloatingRangeValue>;
    onChange: (field: string, value: FloatingRangeValue) => void;
    /** Clears every floating filter in one change. */
    onClearAll: () => void;
    /** Hides the panel: the same state the toolbar's Filters toggle flips. */
    onClose: () => void;
    /** Floating fields also used in a filter set only the Advanced builder edits. */
    filteredElsewhere?: ReadonlySet<string>;
};

/** One floating field's date range: presets, a two-month calendar, and Clear. */
export function DateRangeFilter({
    filter,
    value,
    timeZone,
    onChange,
}: {
    filter: FloatingFilterSchema;
    value: FloatingRangeValue;
    timeZone: string | undefined;
    onChange: (field: string, value: FloatingRangeValue) => void;
}) {
    const [open, setOpen] = useState(false);
    const labelId = useId();
    const isSet = hasRangeValue(value);
    // Worked out on each render: a rolling range needs today to show its
    // dates even when the picker is closed.
    const today = todayIn(timeZone);
    const dates = datesOn(value, today);
    const selected: DateRange | undefined = isSet
        ? {
              from: dates.from ? parseIsoDate(dates.from) : undefined,
              to: dates.to ? parseIsoDate(dates.to) : undefined,
          }
        : undefined;
    const selectedPreset = open ? matchingPreset(value, today) : null;

    return (
        <div role="group" aria-labelledby={labelId} className="space-y-1.5">
            <div className="flex items-center gap-1.5">
                <span id={labelId} className="text-sm font-medium">
                    {filter.header}
                </span>
                {isSet && (
                    <span className="inline-flex items-center">
                        <span
                            aria-hidden="true"
                            className="size-1.5 rounded-full bg-primary"
                        />
                        <span className="sr-only">active</span>
                    </span>
                )}
            </div>
            <div className="relative">
                <Popover open={open} onOpenChange={setOpen}>
                    <PopoverTrigger asChild>
                        <Button
                            variant="outline"
                            size="sm"
                            // A field, not a button: it draws the form controls' border, and focuses as they do.
                            className={cn(
                                'w-full justify-start border-control font-normal focus-visible:border-primary',
                                isSet ? 'pr-8' : 'text-muted-foreground',
                            )}
                        >
                            <CalendarIcon className="size-4" />
                            <span className="truncate">
                                {formatRangeLabel(value)}
                            </span>
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent
                        className="w-auto max-w-[calc(100vw-2rem)] p-0"
                        align="start"
                    >
                        <div className="flex flex-col sm:flex-row">
                            <div
                                role="group"
                                aria-label="Presets"
                                className="flex flex-wrap gap-1 border-b p-2 sm:w-36 sm:flex-col sm:flex-nowrap sm:border-r sm:border-b-0"
                            >
                                {DATE_RANGE_PRESETS.map((preset) => {
                                    const isSelected =
                                        selectedPreset === preset.key;

                                    return (
                                        <Button
                                            key={preset.key}
                                            variant={
                                                isSelected
                                                    ? 'secondary'
                                                    : 'ghost'
                                            }
                                            size="sm"
                                            className="justify-start font-normal"
                                            aria-pressed={isSelected}
                                            onClick={() => {
                                                onChange(
                                                    filter.field,
                                                    presetRange(
                                                        preset.key,
                                                        today,
                                                    ),
                                                );
                                                setOpen(false);
                                            }}
                                        >
                                            {preset.label}
                                        </Button>
                                    );
                                })}
                            </div>
                            <div>
                                {/* Below sm only the first month shows; the nav still steps one month. */}
                                <Calendar
                                    mode="range"
                                    numberOfMonths={2}
                                    className="max-sm:[&_.rdp-month+.rdp-month]:hidden"
                                    defaultMonth={selected?.from}
                                    selected={selected}
                                    onSelect={(range) =>
                                        onChange(filter.field, {
                                            from: range?.from
                                                ? formatIsoDate(range.from)
                                                : undefined,
                                            to: range?.to
                                                ? formatIsoDate(range.to)
                                                : undefined,
                                        })
                                    }
                                />
                                <div className="border-t p-2">
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        className="w-full"
                                        onClick={() =>
                                            onChange(filter.field, {})
                                        }
                                    >
                                        Clear
                                    </Button>
                                </div>
                            </div>
                        </div>
                    </PopoverContent>
                </Popover>
                {isSet && (
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Clear ${filter.header}`}
                        className="absolute top-1/2 right-1 size-6 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        onClick={() => onChange(filter.field, {})}
                    >
                        <X className="size-3.5" />
                    </Button>
                )}
            </div>
        </div>
    );
}

/**
 * The floating-filter panel on a grid page: a box like the table's, headed
 * on the table header's gray. Beside the table from md up, kept in view
 * while the page scrolls; stacked above it, full width, below md.
 */
export function FloatingFilterSidebar({
    floatingFilters,
    values,
    onChange,
    onClearAll,
    onClose,
    filteredElsewhere,
}: FloatingFilterSidebarProps) {
    const { timezone } = useUiAdapter();
    const activeCount = activeRangeCount(values);
    const headingId = useId();

    return (
        <aside
            aria-labelledby={headingId}
            className="w-full shrink-0 overflow-hidden rounded-md border md:sticky md:top-0 md:max-h-full md:w-64 md:self-start md:overflow-y-auto"
        >
            <header className="flex h-10 items-center gap-2 border-b bg-muted pr-1 pl-3">
                <h2
                    id={headingId}
                    className="text-sm font-medium text-muted-foreground"
                >
                    Filters
                </h2>
                {activeCount > 0 && (
                    <span
                        data-testid="filters-active-count"
                        className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-medium text-primary-foreground tabular-nums"
                    >
                        {activeCount}
                        <span className="sr-only"> active</span>
                    </span>
                )}
                <div className="ml-auto flex items-center">
                    {activeCount > 0 && (
                        <Button
                            variant="link"
                            size="sm"
                            className="h-7 px-2 text-muted-foreground hover:text-foreground"
                            onClick={onClearAll}
                        >
                            Clear all
                        </Button>
                    )}
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Close filters"
                        className="size-7 text-muted-foreground hover:text-foreground"
                        onClick={onClose}
                    >
                        <X className="size-4" />
                    </Button>
                </div>
            </header>
            <div className="space-y-4 p-3">
                {floatingFilters.map((filter) =>
                    filter.type === 'date_range' ? (
                        <div key={filter.field} className="space-y-1">
                            <DateRangeFilter
                                filter={filter}
                                value={values[filter.field] ?? {}}
                                timeZone={timezone}
                                onChange={onChange}
                            />
                            {filteredElsewhere?.has(filter.field) && (
                                <p className="text-xs text-muted-foreground">
                                    Also filtered in Advanced.
                                </p>
                            )}
                        </div>
                    ) : (
                        // Future filter types must fail visible, not silent.
                        <p
                            key={filter.field}
                            className="text-xs text-destructive"
                        >
                            Unsupported filter type: {filter.type}
                        </p>
                    ),
                )}
            </div>
        </aside>
    );
}
