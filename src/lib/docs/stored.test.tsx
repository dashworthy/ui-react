import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { resetStored, useStored, writeStored } from './stored';

function Reader({ name }: { name: string }) {
    const [value] = useStored('docs-test-key');

    return <p data-testid={name}>{value ?? 'none'}</p>;
}

afterEach(() => {
    resetStored();
    window.localStorage.clear();
});

describe('useStored', () => {
    it('reads null for a key never written', () => {
        render(<Reader name="a" />);

        expect(screen.getByTestId('a')).toHaveTextContent('none');
    });

    it('reads what localStorage holds', () => {
        window.localStorage.setItem('docs-test-key', 'on');

        render(<Reader name="a" />);

        expect(screen.getByTestId('a')).toHaveTextContent('on');
    });

    it('updates every reader of a key on a write', () => {
        render(
            <>
                <Reader name="a" />
                <Reader name="b" />
            </>,
        );

        act(() => writeStored('docs-test-key', 'wrap'));

        expect(screen.getByTestId('a')).toHaveTextContent('wrap');
        expect(screen.getByTestId('b')).toHaveTextContent('wrap');
        expect(window.localStorage.getItem('docs-test-key')).toBe('wrap');
    });

    it('removes the value on a write of null', () => {
        window.localStorage.setItem('docs-test-key', 'on');
        render(<Reader name="a" />);

        act(() => writeStored('docs-test-key', null));

        expect(screen.getByTestId('a')).toHaveTextContent('none');
        expect(window.localStorage.getItem('docs-test-key')).toBeNull();
    });

    it("takes another tab's write over this page's own", () => {
        render(<Reader name="a" />);
        act(() => writeStored('docs-test-key', 'mine'));

        act(() => {
            window.localStorage.setItem('docs-test-key', 'theirs');
            window.dispatchEvent(new StorageEvent('storage', { key: 'docs-test-key' }));
        });

        expect(screen.getByTestId('a')).toHaveTextContent('theirs');
    });
});
