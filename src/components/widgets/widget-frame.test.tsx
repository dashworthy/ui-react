import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { widgetHeightClass } from '../../lib/widgets/heights';
import { renderWithAdapter, testAdapter } from '../../test-support';
import { worst } from '@dashworthy/ui-react';
import { WidgetFrame } from './widget-frame';


describe('WidgetFrame', () => {
    it('shows the title and the body', () => {
        render(
            <WidgetFrame title="Signups" height="medium">
                <p>body</p>
            </WidgetFrame>,
        );

        expect(screen.getByText('Signups')).toBeInTheDocument();
        expect(screen.getByText('body')).toBeInTheDocument();
    });

    it('shows a skeleton instead of the body while loading', () => {
        render(
            <WidgetFrame title="Signups" height="medium" status="loading">
                <p>body</p>
            </WidgetFrame>,
        );

        expect(screen.queryByText('body')).not.toBeInTheDocument();
    });

    it('shows the alert, not the skeleton, when one fetch loads and another failed', () => {
        const { container } = render(
            <WidgetFrame
                title="Signups"
                height="medium"
                status={worst('loading', 'failed')}
            >
                <p>body</p>
            </WidgetFrame>,
        );

        expect(container.querySelector('[data-slot="skeleton"]')).toBeNull();
        expect(screen.getByRole('alert')).toHaveTextContent(/signups/i);
    });

    it('shows an alert naming the widget when the request failed', () => {
        render(
            <WidgetFrame title="Signups" height="medium" status="failed">
                <p>body</p>
            </WidgetFrame>,
        );

        expect(screen.queryByText('body')).not.toBeInTheDocument();
        expect(screen.getByRole('alert')).toHaveTextContent(/signups/i);
    });

    /*
     | A widget behind a step-up the viewer has not passed lately asks for it
     | in place of its body, and goes to the confirm page only when asked.
     */
    it('asks for a confirmation in place of the body when locked, and confirms on the button', async () => {
        const adapter = testAdapter();
        adapter.confirm.available = true;

        renderWithAdapter(
            <WidgetFrame
                title="Invitations"
                height="medium"
                status={worst('locked', 'failed')}
            >
                <p>body</p>
            </WidgetFrame>,
            adapter,
        );

        expect(screen.queryByText('body')).not.toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(
            screen.getByText('Confirm your password to see this.'),
        ).toBeInTheDocument();
        expect(adapter.confirm.open).not.toHaveBeenCalled();

        await userEvent.click(
            screen.getByRole('button', { name: 'Confirm password' }),
        );

        expect(adapter.confirm.open).toHaveBeenCalledOnce();
    });

    /*
     | The height setting sizes the whole card, header included, so two
     | widgets on the same setting are the same height whatever is in them.
     | The body is the part that gives: it takes what the header leaves and
     | clips rather than pushing the card taller.
     */
    it('sizes the whole card and lets the body take the remaining space', () => {
        const { container } = render(
            <WidgetFrame title="Grid" height="tall">
                <p>body</p>
            </WidgetFrame>,
        );

        const card = container.querySelector('[data-slot="card"]')!;
        const content = container.querySelector('[data-slot="card-content"]')!;

        expect(card).toHaveClass(widgetHeightClass('tall'), 'flex-col');
        expect(content).not.toHaveClass(widgetHeightClass('tall'));
        expect(content).toHaveClass(
            'flex',
            'flex-col',
            'flex-1',
            'min-h-0',
            'overflow-hidden',
        );
    });

    /*
     | Extra short leaves the body about 88px under the fixed header. It is
     | small, but the body still renders and clips inside the card rather
     | than spilling out of it. Extra tall is sized the same way.
     */
    it.each(['xs', 'xl'] as const)(
        'renders the body inside a %s card without letting it grow the card',
        (height) => {
            const { container } = render(
                <WidgetFrame title="Signups" height={height}>
                    <p>body</p>
                </WidgetFrame>,
            );

            const card = container.querySelector('[data-slot="card"]')!;
            const content = container.querySelector(
                '[data-slot="card-content"]',
            )!;

            expect(screen.getByText('body')).toBeInTheDocument();
            expect(card).toHaveClass(widgetHeightClass(height), 'pt-0');
            expect(content).toHaveClass('flex-1', 'min-h-0', 'overflow-hidden');
        },
    );

    /*
     | A header that grew with its content would shrink that widget's body
     | below its neighbours'. One fixed height for every widget.
     */
    it('keeps the header one fixed height', () => {
        const { container } = render(
            <WidgetFrame title="Signups" height="medium">
                <p>body</p>
            </WidgetFrame>,
        );

        expect(
            container.querySelector('[data-slot="card-header"]'),
        ).toHaveClass('h-14', 'shrink-0');
    });

    /*
     | Like shadcn's cards, the header is set off from the body by a rule, and
     | the card drops its top padding so the header's own height holds the
     | title: the header still takes the 56px the padding and title took.
     */
    it('separates the header from the body with a bottom border', () => {
        const { container } = render(
            <WidgetFrame title="Signups" height="medium">
                <p>body</p>
            </WidgetFrame>,
        );

        expect(
            container.querySelector('[data-slot="card-header"]'),
        ).toHaveClass('border-b');
        expect(container.querySelector('[data-slot="card"]')).toHaveClass(
            'pt-0',
        );
    });

    /*
     | The header names the widget even while the body is a skeleton or an
     | alert, so a broken or loading card can still be told apart.
     */
    it.each([
        ['loading', 'loading'],
        ['failed', 'failed'],
    ] as const)('keeps the title in the header while %s', (_state, status) => {
        const { container } = render(
            <WidgetFrame title="Signups" height="medium" status={status}>
                <p>body</p>
            </WidgetFrame>,
        );

        const header = container.querySelector<HTMLElement>(
            '[data-slot="card-header"]',
        )!;

        expect(screen.queryByText('body')).not.toBeInTheDocument();
        expect(header).toHaveTextContent(/^Signups$/);
    });

    /*
     | A flush body runs edge to edge, like shadcn's table in a card: no side
     | padding, no bottom padding and no gap under the header's rule, so its
     | content touches the card's left, right and bottom edges. The body is
     | rounded at the bottom and clips, so nothing square pokes past the
     | card's rounded corners.
     */
    it('drops the body padding and the header gap when flush', () => {
        const { container } = render(
            <WidgetFrame title="Grid" height="medium" flush>
                <p>body</p>
            </WidgetFrame>,
        );

        const card = container.querySelector('[data-slot="card"]')!;
        const content = container.querySelector('[data-slot="card-content"]')!;

        expect(card).toHaveClass('gap-0', 'pb-0', 'pt-0');
        expect(card).not.toHaveClass('gap-6', 'py-6');
        expect(content).toHaveClass('px-0', 'rounded-b-xl', 'overflow-hidden');
        expect(content).not.toHaveClass('px-6');
        expect(screen.getByText('body').parentElement).toBe(content);
    });

    it('keeps the body padding and the header gap when not flush', () => {
        const { container } = render(
            <WidgetFrame title="Signups" height="medium">
                <p>body</p>
            </WidgetFrame>,
        );

        const card = container.querySelector('[data-slot="card"]')!;
        const content = container.querySelector('[data-slot="card-content"]')!;

        expect(card).not.toHaveClass('gap-0', 'pb-0');
        expect(content).toHaveClass('px-6');
        expect(content).not.toHaveClass('px-0');
    });

    it('leaves the header exactly as it is when flush', () => {
        const header = (flush: boolean) =>
            render(
                <WidgetFrame title="Signups" height="medium" flush={flush}>
                    <p>body</p>
                </WidgetFrame>,
            ).container.querySelector('[data-slot="card-header"]')!.outerHTML;

        expect(header(true)).toBe(header(false));
    });

    /*
     | Only the body's own content runs flush. A skeleton or an alert would
     | look broken touching the card's edges, so they keep the inset the card
     | gives them when it is not flush.
     */
    it.each([
        ['loading', 'loading', '[data-slot="skeleton"]'],
        ['failed', 'failed', '[role="alert"]'],
    ] as const)(
        'keeps the inset around the body while %s and flush',
        (_s, f, sel) => {
            const { container } = render(
                <WidgetFrame title="Grid" height="medium" flush status={f}>
                    <p>body</p>
                </WidgetFrame>,
            );

            const content = container.querySelector(
                '[data-slot="card-content"]',
            )!;
            const inset = container.querySelector(sel)!.parentElement!;

            expect(inset).not.toBe(content);
            expect(inset.parentElement).toBe(content);
            expect(inset).toHaveClass('p-6', 'flex-1', 'min-h-0');
        },
    );

    it('holds only the title in the header', () => {
        const { container } = render(
            <WidgetFrame title="Signups" height="medium">
                <p>body</p>
            </WidgetFrame>,
        );

        const header = container.querySelector('[data-slot="card-header"]')!;

        expect(header.children).toHaveLength(1);
        expect(header).toHaveTextContent(/^Signups$/);
    });

    /*
     | jsdom does no layout, so this pins the classes that do it: a long
     | title truncates to one line, its full text kept in a tooltip, instead
     | of wrapping and growing the fixed-height header.
     */
    it('truncates a long title, keeping the full text in a tooltip', () => {
        const { container } = render(
            <WidgetFrame
                title="A very long widget title that will not fit"
                height="medium"
            >
                <p>body</p>
            </WidgetFrame>,
        );

        const title = container.querySelector('[data-slot="card-title"]')!;

        expect(title).toHaveClass('min-w-0', 'truncate');
        expect(title).toHaveAttribute(
            'title',
            'A very long widget title that will not fit',
        );
    });
});
