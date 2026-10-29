import { Filter } from 'lucide-react';
import { useState } from 'react';
import type { ColumnFilterSet, GridColumnSchema } from '../../lib/grid/types';
import { Button } from '../button';
import { Popover, PopoverContent, PopoverTrigger } from '../popover';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../tooltip';
import { FilterSetEditor } from './filter-set-editor';

type ColumnFilterProps = {
    column: GridColumnSchema;
    value: ColumnFilterSet | undefined;
    onChange: (value: ColumnFilterSet | undefined) => void;
    /** The column is also used in a filter set only the Advanced builder edits. */
    filteredElsewhere?: boolean;
};

export function ColumnFilter({
    column,
    value,
    onChange,
    filteredElsewhere = false,
}: ColumnFilterProps) {
    const [open, setOpen] = useState(false);

    return (
        <Popover open={open} onOpenChange={setOpen}>
            {/*
             * The header cell sits outside the Toolbar, so this control brings
             * its own provider rather than depending on one further up.
             */}
            <TooltipProvider delayDuration={0}>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <PopoverTrigger asChild>
                            <Button
                                variant="ghost"
                                size="sm"
                                aria-label={`Filter ${column.header}`}
                                className={
                                    value || filteredElsewhere
                                        ? 'text-blue-500'
                                        : 'text-muted-foreground'
                                }
                            >
                                <Filter className="size-3.5" />
                            </Button>
                        </PopoverTrigger>
                    </TooltipTrigger>
                    {/*
                     * Suppressed while the popover is open — the editor it
                     * opened already says what the control does, and the
                     * tooltip would sit on top of it.
                     */}
                    {!open && (
                        <TooltipContent>Filter {column.header}</TooltipContent>
                    )}
                </Tooltip>
            </TooltipProvider>
            <PopoverContent align="start" className="w-64 overflow-hidden p-0">
                {open && filteredElsewhere && (
                    <p className="border-b bg-muted px-3 py-2 text-xs text-muted-foreground">
                        Also filtered in Advanced.
                    </p>
                )}
                {open && (
                    <FilterSetEditor
                        column={column}
                        value={value}
                        onApply={(next) => {
                            onChange(next);
                            setOpen(false);
                        }}
                        onClear={() => {
                            onChange(undefined);
                            setOpen(false);
                        }}
                    />
                )}
            </PopoverContent>
        </Popover>
    );
}
