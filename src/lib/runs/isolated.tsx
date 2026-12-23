import type { ReactNode } from 'react';

/**
 * Text from a run's data, set apart from the text around it: its direction
 * is its own (`dir="auto"`), and it is bidi-isolated, so a right-to-left
 * override in a name does not reverse the words after it.
 */
export function Isolated({ children }: { children: ReactNode }) {
    return (
        <span dir="auto" className="[unicode-bidi:isolate]">
            {children}
        </span>
    );
}
