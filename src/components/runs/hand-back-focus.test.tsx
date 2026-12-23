import { render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inShadow } from '../../test-shadow';
import { useHandBackFocus } from './run-tree-reason';

/*
 | #26's hand-back: when a part of a view goes with focus in it (a gate's
 | status once answered, a Stop once the card moves on, the fleet's open
 | tree once folded), focus goes back to the view rather than to the page.
 | In a shadow root, `document.activeElement` is the root's host, not what
 | has focus in it, so the hook reads the active element of each part's own
 | root.
 */

function Part({ handBack }: { handBack: () => void }) {
    const box = useRef<HTMLDivElement>(null);

    useHandBackFocus([box], handBack);

    return (
        <div ref={box}>
            <button type="button">Inside</button>
        </div>
    );
}

function View({ shown, handBack }: { shown: boolean; handBack: () => void }) {
    return (
        <div>
            <button type="button">Outside</button>
            {shown ? <Part handBack={handBack} /> : null}
        </div>
    );
}

afterEach(() => {
    document.body.innerHTML = '';
});

describe('useHandBackFocus', () => {
    it('hands focus back when its part goes with focus in it', () => {
        const handBack = vi.fn();
        const { getByText, rerender } = render(<View shown handBack={handBack} />);

        getByText('Inside').focus();
        rerender(<View shown={false} handBack={handBack} />);

        expect(handBack).toHaveBeenCalledOnce();
    });

    it('hands nothing back when focus is elsewhere', () => {
        const handBack = vi.fn();
        const { getByText, rerender } = render(<View shown handBack={handBack} />);

        getByText('Outside').focus();
        rerender(<View shown={false} handBack={handBack} />);

        expect(handBack).not.toHaveBeenCalled();
    });

    it('hands focus back in a shadow root, where the page’s active element is the host', () => {
        const { host, shadow, mount } = inShadow();
        const handBack = vi.fn();
        const { rerender } = render(<View shown handBack={handBack} />, { container: mount });

        mount.querySelectorAll('button')[1].focus();

        expect(shadow.activeElement).toBe(mount.querySelectorAll('button')[1]);
        expect(document.activeElement).toBe(host);

        rerender(<View shown={false} handBack={handBack} />);

        expect(handBack).toHaveBeenCalledOnce();
    });

    it('hands nothing back in a shadow root when focus is elsewhere in it', () => {
        const { mount } = inShadow();
        const handBack = vi.fn();
        const { rerender } = render(<View shown handBack={handBack} />, { container: mount });

        mount.querySelectorAll('button')[0].focus();
        rerender(<View shown={false} handBack={handBack} />);

        expect(handBack).not.toHaveBeenCalled();
    });
});
