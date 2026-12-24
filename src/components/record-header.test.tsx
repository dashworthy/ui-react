import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { RecordHeader } from './record-header';

describe('RecordHeader', () => {
    it("draws the record's name as the page's heading, its line below, and its actions", () => {
        render(<RecordHeader title="coder" description="Worker · version 4" actions={<button type="button">Retire</button>} />);

        const header = screen.getByRole('banner');

        expect(screen.getByRole('heading', { level: 1, name: 'coder' })).toBeInTheDocument();
        expect(header).toHaveTextContent('coderWorker · version 4Retire');
        expect(screen.getByRole('button', { name: 'Retire' })).toBeInTheDocument();
    });

    it('sets its badge beside the name, and takes a class of its own', () => {
        render(<RecordHeader title="triager" badge={<span>Retired</span>} description="Prompt · version 2" actions={null} className="mb-6" />);

        expect(screen.getByRole('heading', { level: 1, name: 'triager' }).nextElementSibling).toHaveTextContent('Retired');
        expect(screen.getByRole('banner')).toHaveClass('mb-6', 'flex-wrap');
    });
});
