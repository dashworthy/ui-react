import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Step, Steps } from './steps';

const numbers = () =>
    screen.getAllByRole('listitem').map((item) => item.querySelector('[aria-hidden="true"]')?.textContent);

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
        expect(screen.getByRole('list')).toHaveClass('not-prose');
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

    it("keeps a step's content inside the step, in the article's styles", () => {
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
        const code = within(first!).getByText(/loom gate approve/);

        expect(code.closest('.docs-prose')).toHaveClass('prose');
        expect(second!.querySelector('.docs-prose')).toBeNull();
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
});
