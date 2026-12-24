import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/*
 * Sample text for the markdown editor's and preview's stories: invented
 * worker instructions, as Loom sends to a coding agent. Story-only: no
 * entry exports it.
 */

export const INSTRUCTIONS = `## The goal

Add a retry to the payment webhook handler, so a timeout from the bank is tried again **three times** before the run fails.

## Steps

1. Read \`app/Webhooks/PaymentHandler.php\` and its tests.
2. Wrap the bank call in a retry that waits 1, 2 and 4 seconds.
3. Run the tests, and fix what fails.

## Rules

- Change nothing outside the webhook handler.
- Keep the log lines as they are, and _never_ log a card number.
- [ ] Add a test for each retry.
`;

export const CODE_AND_TABLE = `## Checks to run

| Check | Command | Must pass |
| --- | --- | :---: |
| Tests | \`npm test\` | yes |
| Types | \`npx tsc --noEmit\` | yes |
| Lint | \`npm run lint\` | no |

\`\`\`ts
export async function retry<T>(run: () => Promise<T>, waits = [1000, 2000, 4000]): Promise<T> {
    for (const wait of waits) {
        try {
            return await run();
        } catch {
            await new Promise((resolve) => setTimeout(resolve, wait));
        }
    }

    return run();
}
\`\`\`

See [the retry guide](https://example.com/guides/retries) before you start.
`;

export const DIAGRAM = `## The flow

\`\`\`mermaid
flowchart LR
    plan[Plan] --> build[Build]
    build --> test{Tests pass?}
    test -- yes --> ship[Open the pull request]
    test -- no --> build
\`\`\`

Stop at the pull request: a person reviews it.
`;

export const BROKEN_DIAGRAM = `## The flow

\`\`\`mermaid
flowchart LR
    plan[Plan] --> build[Build
    build -->
\`\`\`

The rest of the instructions still show.
`;

/**
 * Its children inside an open shadow root, with a copy of the page's
 * stylesheets in it, as an app that holds its UI in a web component draws
 * them. With `dark`, the host has the dark class, as theme.css's
 * :host(.dark) reads it. A dashed line round the host marks the root's edge.
 */
export function InShadowRoot({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
    const host = useRef<HTMLDivElement>(null);
    const [mount, setMount] = useState<HTMLElement | null>(null);

    useLayoutEffect(() => {
        const element = host.current!;
        const shadow = element.shadowRoot ?? element.attachShadow({ mode: 'open' });
        const inner = document.createElement('div');

        shadow.replaceChildren(...[...document.querySelectorAll('style, link[rel="stylesheet"]')].map((sheet) => sheet.cloneNode(true)), inner);
        inner.className = 'bg-background p-4 text-foreground';
        setMount(inner);
    }, []);

    return (
        <div ref={host} data-shadow-host="" className={`border-dashed border-border [border-width:1px]${dark ? ' dark' : ''}`}>
            {mount && createPortal(children, mount)}
        </div>
    );
}
