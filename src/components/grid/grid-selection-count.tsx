import { useGridSelection } from '../../lib/grid/grid-selection-context';

/** "N selected" indicator driven by the grid selection context. */
export function GridSelectionCount() {
    const { selectedRows } = useGridSelection();

    if (selectedRows.length === 0) {
        return null;
    }

    return (
        <span className="text-sm text-muted-foreground">
            {selectedRows.length} selected
        </span>
    );
}
