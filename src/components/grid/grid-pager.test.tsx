import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { GridDataResponse } from '../../lib/grid/types';
import { renderWithTooltips } from '../../test-support';
import { GridPager } from './grid-pager';

const meta: GridDataResponse = {
    data: [],
    current_page: 2,
    per_page: 25,
    total: 60,
    last_page: 3,
    from: 26,
    to: 50,
};

describe('GridPager', () => {
    it('shows the range and page position', () => {
        render(<GridPager meta={meta} onPageChange={vi.fn()} />);
        expect(screen.getByText(/26.*50.*60/)).toBeInTheDocument();
        expect(screen.getByText(/page 2 of 3/i)).toBeInTheDocument();
    });

    it('pages backward and forward within bounds', async () => {
        const onPageChange = vi.fn();
        render(<GridPager meta={meta} onPageChange={onPageChange} />);
        await userEvent.click(
            screen.getByRole('button', { name: /previous/i }),
        );
        expect(onPageChange).toHaveBeenCalledWith(1);
        await userEvent.click(screen.getByRole('button', { name: /next/i }));
        expect(onPageChange).toHaveBeenCalledWith(3);
    });

    it('disables next on the last page', () => {
        render(
            <GridPager
                meta={{ ...meta, current_page: 3 }}
                onPageChange={vi.fn()}
            />,
        );
        expect(screen.getByRole('button', { name: /next/i })).toBeDisabled();
    });

    /*
     * Every icon-only control in a managed grid names itself on hover. These
     * two were the last that did not.
     */
    it.each([['Previous page'], ['Next page']])(
        'names the %s control with a tooltip',
        async (label) => {
            renderWithTooltips(
                <GridPager meta={meta} onPageChange={vi.fn()} />,
            );

            await userEvent.hover(screen.getByRole('button', { name: label }));

            expect(await screen.findAllByText(label)).not.toHaveLength(0);
        },
    );

    it('wraps onto a second line rather than overflowing a narrow screen', () => {
        const { container } = render(
            <GridPager
                meta={meta}
                onPageChange={vi.fn()}
                pageSize={25}
                onPageSizeChange={vi.fn()}
            />,
        );

        expect(container.firstElementChild).toHaveClass('flex-wrap');
        expect(screen.getByText(/page 2 of 3/i).parentElement).toHaveClass(
            'flex-wrap',
        );
    });

    it('offers no page size choice unless its grid takes one', () => {
        render(<GridPager meta={meta} onPageChange={vi.fn()} pageSize={25} />);

        expect(
            screen.queryByRole('combobox', { name: 'Rows per page' }),
        ).not.toBeInTheDocument();
    });

    it('changes the page size, offering the grid’s own size among the choices', async () => {
        const onPageSizeChange = vi.fn();
        render(
            <GridPager
                meta={meta}
                onPageChange={vi.fn()}
                pageSize={30}
                onPageSizeChange={onPageSizeChange}
            />,
        );

        const select = screen.getByRole('combobox', { name: 'Rows per page' });
        expect(select).toHaveTextContent('30 per page');

        await userEvent.click(select);
        expect(
            screen.getAllByRole('option').map((option) => option.textContent),
        ).toEqual([
            '10 per page',
            '25 per page',
            '30 per page',
            '50 per page',
            '100 per page',
        ]);

        await userEvent.click(
            screen.getByRole('option', { name: '100 per page' }),
        );
        expect(onPageSizeChange).toHaveBeenCalledWith(100);
    });
});
