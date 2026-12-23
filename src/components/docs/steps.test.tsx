import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { stylesheetFor, winner } from '../../lib/docs/cascade';
import { below, docsColor } from '../../test-contrast';
import { serverThenHydrate } from '../../lib/docs/server-render';
import { Step, Steps } from './steps';

/** Each step's number as it is drawn, without what only a screen reader hears. */
const numbers = () =>
    screen.getAllByRole('listitem').map((item) => item.firstElementChild?.lastChild?.textContent);

/** A margin or padding of none, as Tailwind writes it. */
const NONE = /^(0|calc\(var\(--spacing\) \* 0\))$/;

describe('Steps', () => {
    it('numbers each step from 1, with its text', () => {
        render(
            <Steps>
                <Step lead="Run the command that your coding agent gave you." />
                <Step lead="Type the run id to confirm." />
                <Step lead="Tell your coding agent to continue." />
            </Steps>,
        );

        expect(numbers()).toEqual(['1', '2', '3']);
        expect(screen.getAllByRole('listitem')[1]).toHaveTextContent('Type the run id to confirm.');
    });

    it('starts from another number', () => {
        render(
            <Steps start={3}>
                <Step lead="End the run." />
                <Step lead="Start a new run." />
            </Steps>,
        );

        expect(numbers()).toEqual(['3', '4']);
    });

    it('tells a screen reader each step and its number, from the start it is given', () => {
        render(
            <Steps start={3}>
                <Step lead="End the run." />
                <Step lead="Start a new run." />
            </Steps>,
        );

        const list = screen.getByRole('list');
        const [first, second] = screen.getAllByRole('listitem');

        expect(list).toHaveAttribute('start', '3');
        // Safari drops the list role of a list with no markers unless it is given.
        expect(list).toHaveAttribute('role', 'list');
        expect(first!.firstElementChild).not.toHaveAttribute('aria-hidden');
        expect(first!.firstElementChild).toHaveTextContent('Step 3');
        expect(second!.firstElementChild).toHaveTextContent('Step 4');
        expect(within(first!).getByText('Step')).toHaveClass('sr-only');
    });

    it("keeps a step's content inside the step", () => {
        render(
            <Steps>
                <Step lead="Type the run id to confirm.">
                    <pre>
                        <code>$ loom gate approve r-0001 --reason &quot;The plan is good&quot;</code>
                    </pre>
                </Step>
                <Step lead="Tell your coding agent to continue." />
            </Steps>,
        );

        const [first, second] = screen.getAllByRole('listitem');

        expect(within(first!).getByText(/loom gate approve/)).toBeInTheDocument();
        expect(second!.querySelector('pre')).toBeNull();
    });

    it('skips what is not a step, such as a condition that is false', () => {
        const showTip = false;

        render(
            <Steps>
                <Step lead="Edit the flow." />
                {showTip && <Step lead="A tip." />}
                {null}
                <Step lead={<>Run <code>loom validate</code> until it shows no problems.</>} />
            </Steps>,
        );

        expect(numbers()).toEqual(['1', '2']);
        expect(screen.getAllByRole('listitem')[1]!.querySelector('code')).toHaveTextContent('loom validate');
    });

    it('numbers the steps inside a fragment one by one', () => {
        const checks = true;

        render(
            <Steps>
                <Step lead="Edit the flow." />
                {checks && (
                    <>
                        <Step lead="Check it with loom validate." />
                        <Step lead="Check the pack with loom validate --pack." />
                    </>
                )}
                <Step lead="Start a run." />
            </Steps>,
        );

        expect(numbers()).toEqual(['1', '2', '3', '4']);
        expect(screen.getAllByRole('listitem')[2]).toHaveTextContent('Check the pack with loom validate --pack.');
    });

    it('keeps its numbers and text at 4.5:1 on every docs background', () => {
        render(
            <Steps>
                <Step lead="Edit the flow." />
            </Steps>,
        );

        const item = screen.getByRole('listitem');

        expect(
            below(4.5, [
                ['number', docsColor(item.firstElementChild!.className, 'text')],
                ['lead', docsColor(item.querySelector('.min-w-0 > div')!.className, 'text')],
            ]),
        ).toEqual([]);
    });

    it("draws a number's circle with a border style of its own, so it shows in a shadow root too", async () => {
        const { container } = render(
            <Steps>
                <Step lead="Edit the flow." />
            </Steps>,
        );
        const number = screen.getByRole('listitem').firstElementChild!;
        const sheet = await stylesheetFor(container);

        // Tailwind's `border` reads --tw-border-style, which only an @property rule sets, and a shadow root registers none.
        expect(winner(number, ['border-style'], sheet)?.value).toBe('solid');
        expect(winner(number, ['border-width'], sheet)?.value).toBe('1px');
    });

    it('hydrates the HTML the server drew, with no mismatch', async () => {
        const { html, errors, recovered, container } = await serverThenHydrate(
            <Steps start={2}>
                <Step lead="Edit the flow." />
                <>
                    <Step lead="Check it." />
                </>
            </Steps>,
        );

        expect(html).toContain('start="2"');
        expect(errors).toEqual([]);
        expect(recovered).toEqual([]);
        expect(container.querySelectorAll('li')).toHaveLength(2);
        container.remove();
    });
});

describe('Steps in an article', () => {
    it("gives a step's text and content the article's styles, and the list its own", async () => {
        const { container } = render(
            <article className="prose docs-prose">
                <Steps>
                    <Step
                        lead={
                            <>
                                Build it from <a href="#source">source</a>:
                            </>
                        }
                    >
                        <pre>
                            <code>git clone https://github.com/workflowable/loom.git && cd loom</code>
                        </pre>
                    </Step>
                    <Step lead="Run it." />
                </Steps>
            </article>,
        );
        const sheet = await stylesheetFor(container);
        const pre = container.querySelector('pre')!;
        const list = container.querySelector('ol')!;
        const step = container.querySelector('li')!;
        const prose = expect.stringMatching(/^\.prose /);

        // The article's code block: its padding, its background and its sideways scroll.
        expect(winner(pre, ['overflow-x', 'overflow'], sheet)).toMatchObject({ value: 'auto', selector: prose });
        expect(winner(pre, ['background-color', 'background'], sheet)).toMatchObject({ selector: prose });
        expect(winner(pre, ['padding-top', 'padding-block', 'padding'], sheet)).toMatchObject({ selector: prose });
        // The lead's link is underlined, as every link of the article is.
        expect(winner(container.querySelector('a')!, ['text-decoration-line', 'text-decoration'], sheet)?.value).toBe('underline');
        // The list draws its own numbers, with none of the article's numbers, indents or margins.
        expect(winner(list, ['list-style-type', 'list-style'], sheet)?.value).toBe('none');
        expect(winner(list, ['padding-inline-start', 'padding-inline', 'padding'], sheet)?.value).toMatch(NONE);
        expect(winner(step, ['padding-inline-start', 'padding-inline', 'padding'], sheet)?.value).toMatch(NONE);
        expect(winner(step, ['margin-top', 'margin-block-start', 'margin-block', 'margin'], sheet)?.value).toMatch(NONE);
        // Only the number is the list's own.
        expect(step.firstElementChild).toHaveClass('not-prose');
        expect(list.closest('.not-prose')).toBeNull();
    });
});
