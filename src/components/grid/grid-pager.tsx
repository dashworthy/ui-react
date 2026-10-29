import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ToolbarIconButton } from '../toolbar';
import type { GridDataResponse } from '../../lib/grid/types';
import { cn } from '../../lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../select';
import { TooltipProvider } from '../tooltip';

/** The page sizes offered, plus the grid's own when it is not one of them. */
const PAGE_SIZES = [10, 25, 50, 100];

type GridPagerProps = {
    meta: GridDataResponse | null;
    onPageChange: (page: number) => void;
    /** The rows per page. With `onPageSizeChange`, the pager offers to change it. */
    pageSize?: number;
    onPageSizeChange?: (pageSize: number) => void;
    className?: string;
};

export function GridPager({
    meta,
    onPageChange,
    pageSize,
    onPageSizeChange,
    className,
}: GridPagerProps) {
    if (!meta) {
        return null;
    }

    const { current_page, last_page, from, to, total } = meta;
    const pageSizes =
        pageSize === undefined || PAGE_SIZES.includes(pageSize)
            ? PAGE_SIZES
            : [...PAGE_SIZES, pageSize].sort((a, b) => a - b);

    return (
        <div
            className={cn(
                'flex flex-wrap items-center justify-between gap-2 py-2',
                className,
            )}
        >
            <p className="text-sm text-muted-foreground">
                {total === 0 ? 'No results' : `${from}–${to} of ${total}`}
            </p>
            {/*
             * The pager sits outside the Toolbar, so it carries its own
             * provider rather than relying on one further up the tree.
             */}
            <TooltipProvider delayDuration={0}>
                <div className="flex flex-wrap items-center gap-2">
                    {pageSize !== undefined && onPageSizeChange && (
                        <Select
                            value={String(pageSize)}
                            onValueChange={(value) =>
                                onPageSizeChange(Number(value))
                            }
                        >
                            <SelectTrigger size="sm" aria-label="Rows per page">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {pageSizes.map((size) => (
                                    <SelectItem key={size} value={String(size)}>
                                        {size} per page
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    )}
                    <span className="text-sm text-muted-foreground">
                        Page {current_page} of {last_page}
                    </span>
                    <ToolbarIconButton
                        label="Previous page"
                        icon={<ChevronLeft className="size-4" />}
                        disabled={current_page <= 1}
                        onClick={() => onPageChange(current_page - 1)}
                    />
                    <ToolbarIconButton
                        label="Next page"
                        icon={<ChevronRight className="size-4" />}
                        disabled={current_page >= last_page}
                        onClick={() => onPageChange(current_page + 1)}
                    />
                </div>
            </TooltipProvider>
        </div>
    );
}
