import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useTreeItems } from './use-tree-items';

let seen: ReadonlyMap<string, HTMLElement> = new Map();

/** `generation` gives each item a new element in the same place, as a remount would. */
function Items({ ids, generation = 0 }: { ids: string[]; generation?: number }) {
    const { items, register } = useTreeItems();

    seen = items;

    return (
        <ul>
            {ids.map((id) => (
                <li key={`${id}-${generation}`} ref={(element) => register(id, element)}>
                    {id}
                </li>
            ))}
        </ul>
    );
}

describe('useTreeItems', () => {
    it('keeps each item shown, by id', () => {
        const { container } = render(<Items ids={['a', 'b']} />);

        expect([...seen.keys()]).toEqual(['a', 'b']);
        expect(seen.get('b')).toBe(container.querySelectorAll('li')[1]);
    });

    /*
     | A node gone from the run, or folded away, takes its item with it, so a
     | tree whose run grows and shrinks for hours holds only what it shows.
     */
    it('lets an item go when its element goes', () => {
        const { rerender } = render(<Items ids={['a', 'b', 'c']} />);

        rerender(<Items ids={['a']} />);

        expect([...seen.keys()]).toEqual(['a']);
    });

    it('keeps the element that took an id’s place when the one before lets go', () => {
        const { container, rerender } = render(<Items ids={['a']} />);

        rerender(<Items ids={['a']} generation={1} />);

        expect(seen.get('a')).toBe(container.querySelector('li'));
    });
});
