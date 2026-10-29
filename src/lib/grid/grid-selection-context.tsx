import { createContext, useContext, useMemo } from 'react';
import type { GridRow } from './types';

type GridSelectionContextValue = {
    selectedRows: GridRow[];
};

const GridSelectionContext = createContext<GridSelectionContextValue | null>(
    null,
);

export function GridSelectionProvider({
    selectedRows,
    children,
}: {
    selectedRows: GridRow[];
    children: React.ReactNode;
}) {
    const value = useMemo(() => ({ selectedRows }), [selectedRows]);

    return (
        <GridSelectionContext.Provider value={value}>
            {children}
        </GridSelectionContext.Provider>
    );
}

/**
 * Read the grid's current selection from context. Usable by any component
 * rendered inside a ManagedDataGrid (e.g. via the toolbarStart
 * slot), so toolbar content can react to selection without it being
 * passed in.
 */
export function useGridSelection<Row extends GridRow = GridRow>(): {
    selectedRows: Row[];
} {
    const context = useContext(GridSelectionContext);

    if (!context) {
        throw new Error(
            'useGridSelection must be used within a ManagedDataGrid',
        );
    }

    return { selectedRows: context.selectedRows as Row[] };
}
