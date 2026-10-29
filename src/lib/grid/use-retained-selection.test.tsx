import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useRetainedSelection } from './use-retained-selection';

const page1 = [
    { column_id: 1, column_name: 'Ada' },
    { column_id: 2, column_name: 'Bo' },
];
const page2 = [{ column_id: 3, column_name: 'Cy' }];

describe('useRetainedSelection', () => {
    it('keeps a row selected on an earlier page', () => {
        const { result, rerender } = renderHook(
            ({ rows }) => useRetainedSelection(rows, 'column_id'),
            {
                initialProps: { rows: page1 },
            },
        );

        act(() => result.current.setRowSelection({ '1': true }));
        rerender({ rows: page2 });
        act(() => result.current.setRowSelection({ '1': true, '3': true }));

        expect(result.current.selectedRows).toEqual([page1[0], page2[0]]);
    });

    it('forgets a row once it is deselected', () => {
        const { result, rerender } = renderHook(
            ({ rows }) => useRetainedSelection(rows, 'column_id'),
            {
                initialProps: { rows: page1 },
            },
        );

        act(() => result.current.setRowSelection({ '1': true }));
        rerender({ rows: page2 });
        act(() => result.current.setRowSelection({}));

        expect(result.current.selectedRows).toEqual([]);
    });

    it('answers a refetched row with its fresh object', () => {
        const { result, rerender } = renderHook(
            ({ rows }) => useRetainedSelection(rows, 'column_id'),
            { initialProps: { rows: page1 } },
        );
        const refetched = [
            { column_id: 1, column_name: 'Ada Lovelace' },
            page1[1],
        ];

        act(() => result.current.setRowSelection({ '1': true }));
        rerender({ rows: refetched });
        rerender({ rows: page2 });

        expect(result.current.selectedRows).toEqual([refetched[0]]);
    });

    it('keeps answering a selected row that left the data until it is deselected', () => {
        const { result, rerender } = renderHook(
            ({ rows }) => useRetainedSelection(rows, 'column_id'),
            { initialProps: { rows: page1 } },
        );

        act(() => result.current.setRowSelection({ '2': true }));
        rerender({ rows: [page1[0]] });

        expect(result.current.selectedRows).toEqual([page1[1]]);
    });
});
