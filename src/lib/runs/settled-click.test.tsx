import { fireEvent, render, screen } from '@testing-library/react';
import { useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clickClock, SETTLE_MS, SettleLayoutContext, useSettledClick, useSettleLayout } from './settled-click';
import type { SettleGuard, SettleLayout } from './settled-click';

/* The guard's clock, which each test moves on itself. */
let clockMs = 0;

beforeEach(() => {
    clockMs = 0;
    vi.spyOn(clickClock, 'now').mockImplementation(() => clockMs);
});

afterEach(() => {
    vi.restoreAllMocks();
});

function Guarded({ place = 'a', onPress }: { place?: unknown; onPress: () => void }) {
    const button = useRef<HTMLButtonElement>(null);
    const settled = useSettledClick(place, button);

    return (
        <button
            ref={button}
            type="button"
            onPointerDown={settled.onPointerDown}
            onClick={(event) => {
                if (settled.counts(event)) {
                    onPress();
                }
            }}
        >
            Go
        </button>
    );
}

const go = () => screen.getByRole('button', { name: 'Go' });

/** A pointer's press and click: a pointerdown, then a click with detail 1. */
const pointerClick = () => {
    fireEvent.pointerDown(go());
    fireEvent.click(go(), { detail: 1 });
};

describe('useSettledClick', () => {
    it('counts a key press at once', () => {
        const onPress = vi.fn();

        render(<Guarded onPress={onPress} />);
        fireEvent.click(go(), { detail: 0 });

        expect(onPress).toHaveBeenCalledTimes(1);
    });

    /* Firefox carries out a screen reader's press (NVDA, JAWS) as a click with detail 1 and no pointer events. */
    it('counts a click with no press on the button before it at once, as a key press', () => {
        const onPress = vi.fn();

        render(<Guarded onPress={onPress} />);
        fireEvent.click(go(), { detail: 1 });

        expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('counts a pointer’s click only when its press began half a second or more after the button appeared', () => {
        const onPress = vi.fn();

        render(<Guarded onPress={onPress} />);
        clockMs = SETTLE_MS - 1;
        pointerClick();

        expect(onPress).not.toHaveBeenCalled();

        clockMs = SETTLE_MS;
        pointerClick();

        expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('times a press from its pointerdown: down at 422 ms after a move and up at 587 ms does not count', () => {
        const onPress = vi.fn();
        const { rerender } = render(<Guarded place="a" onPress={onPress} />);

        clockMs = 1_000;
        rerender(<Guarded place="b" onPress={onPress} />);
        clockMs += 422;
        fireEvent.pointerDown(go());
        clockMs += 165;
        fireEvent.click(go(), { detail: 1 });

        expect(onPress).not.toHaveBeenCalled();
    });

    it('never counts a press that began before the button moved in its list', () => {
        const onPress = vi.fn();
        const { rerender } = render(<Guarded place="a" onPress={onPress} />);

        clockMs = 1_000;
        fireEvent.pointerDown(go());
        rerender(<Guarded place="b" onPress={onPress} />);
        clockMs = 5_000;
        fireEvent.click(go(), { detail: 1 });

        expect(onPress).not.toHaveBeenCalled();
    });

    /*
     | A press dragged off the button makes no click. A later screen
     | reader's press, a click with no pointerdown, is not judged by it.
     */
    it('forgets a press whose release was not on the button, so a later screen reader’s press counts', () => {
        const onPress = vi.fn();

        render(<Guarded onPress={onPress} />);
        clockMs = 100;
        fireEvent.pointerDown(go());
        fireEvent.pointerUp(document.body);
        clockMs = 5_100;
        fireEvent.click(go(), { detail: 1 });

        expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('takes a click with no press after a pointer’s click as a key press, the press being used up', () => {
        const onPress = vi.fn();

        render(<Guarded onPress={onPress} />);
        clockMs = 1_000;
        pointerClick();
        fireEvent.click(go(), { detail: 1 });

        expect(onPress).toHaveBeenCalledTimes(2);
    });
});

describe('useSettledClick with a SettleLayout', () => {
    /* Where the button stands: jsdom lays nothing out, so a test says. */
    let top = 100;

    beforeEach(() => {
        top = 100;
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            const y = this.tagName === 'BUTTON' ? top : 0;

            return { x: 0, y, top: y, left: 0, right: 100, bottom: y + 20, width: 100, height: 20, toJSON: () => ({}) } as DOMRect;
        });
    });

    function Layout({ children, checks }: { children: ReactNode; checks: Set<SettleGuard> }) {
        const value = useMemo<SettleLayout>(
            () => ({
                watch: (guard) => {
                    checks.add(guard);

                    return () => {
                        checks.delete(guard);
                    };
                },
                origin: () => null,
                restart: () => checks.forEach((guard) => guard.restart()),
            }),
            [checks],
        );

        return <SettleLayoutContext.Provider value={value}>{children}</SettleLayoutContext.Provider>;
    }

    it('waits again when the layout says it may have moved and the button stands elsewhere', () => {
        const onPress = vi.fn();
        const checks = new Set<SettleGuard>();

        render(
            <Layout checks={checks}>
                <Guarded onPress={onPress} />
            </Layout>,
        );
        clockMs = 1_000;
        top = 300;
        checks.forEach((guard) => guard.check());
        pointerClick();

        expect(onPress).not.toHaveBeenCalled();

        clockMs += SETTLE_MS;
        pointerClick();

        expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('waits again when the button stands elsewhere at the press, though nothing said so', () => {
        const onPress = vi.fn();

        render(
            <Layout checks={new Set()}>
                <Guarded onPress={onPress} />
            </Layout>,
        );
        clockMs = 1_000;
        top = 300;
        pointerClick();

        expect(onPress).not.toHaveBeenCalled();
    });

    it('takes no move into account without a SettleLayout', () => {
        const onPress = vi.fn();

        render(<Guarded onPress={onPress} />);
        clockMs = 1_000;
        top = 300;
        pointerClick();

        expect(onPress).toHaveBeenCalledTimes(1);
    });
});

describe('useSettleLayout', () => {
    /* Where the button stands: jsdom lays nothing out, so a test says. */
    let top = 100;

    beforeEach(() => {
        top = 100;
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            const y = this.tagName === 'BUTTON' ? top : 0;

            return { x: 0, y, top: y, left: 0, right: 100, bottom: y + 20, width: 100, height: 20, toJSON: () => ({}) } as DOMRect;
        });
    });

    /** A view with one guarded button, which draws again each time `tick` changes; `restart` gets the layout's restart. */
    function View({ tick = 0, onPress, restart }: { tick?: number; onPress: () => void; restart?: (layout: SettleLayout) => void }) {
        const frame = useRef<HTMLDivElement>(null);
        const { layout, onPointerEnter, onPointerLeave } = useSettleLayout(frame);

        restart?.(layout);

        return (
            <div ref={frame} data-testid="frame" data-tick={tick} onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave}>
                <SettleLayoutContext.Provider value={layout}>
                    <Guarded onPress={onPress} />
                </SettleLayoutContext.Provider>
            </div>
        );
    }

    const frame = () => screen.getByTestId('frame');

    it('waits again when a draw of the view moves the button under the pointer', () => {
        const onPress = vi.fn();
        const { rerender } = render(<View onPress={onPress} />);

        fireEvent.pointerOver(frame());
        clockMs = 1_000;
        top = 300;
        rerender(<View tick={1} onPress={onPress} />);
        clockMs += 100;
        pointerClick();

        expect(onPress).not.toHaveBeenCalled();

        clockMs += SETTLE_MS - 100;
        pointerClick();

        expect(onPress).toHaveBeenCalledTimes(1);
    });

    /*
     | While the pointer is away, a draw does not measure the buttons. As it
     | comes in (a touch's comes just before its pointerdown), each takes
     | where it stands afresh, so a tap is judged by what was there when the
     | finger landed.
     */
    it('measures nothing on a draw while the pointer is away, and takes each place afresh as it comes in', () => {
        const onPress = vi.fn();
        const { rerender } = render(<View onPress={onPress} />);

        clockMs = 1_000;
        top = 300;
        rerender(<View tick={1} onPress={onPress} />);
        fireEvent.pointerOver(frame());
        pointerClick();

        expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('takes a scroll as no move, so a button that a scroll brings under the pointer counts at once', () => {
        const onPress = vi.fn();

        render(<View onPress={onPress} />);
        fireEvent.pointerOver(frame());
        clockMs = 1_000;
        top = 300;
        fireEvent.scroll(window);
        pointerClick();

        expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('makes every guard wait again when the view says that something over its buttons has gone', () => {
        const onPress = vi.fn();
        let layout: SettleLayout | null = null;

        render(<View onPress={onPress} restart={(given) => (layout = given)} />);
        clockMs = 1_000;
        layout!.restart();
        clockMs += 100;
        pointerClick();

        expect(onPress).not.toHaveBeenCalled();

        clockMs += SETTLE_MS;
        pointerClick();

        expect(onPress).toHaveBeenCalledTimes(1);
    });
});
