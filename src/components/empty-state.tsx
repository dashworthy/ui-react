import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '../lib/utils';

export interface EmptyStateProps {
    /** A lucide icon for what the list holds, drawn in a muted tile and hidden from a screen reader. */
    icon: LucideIcon;
    /** What the list holds, such as "No active workers". */
    title: string;
    /** What the list is for and who adds to it, such as which button adds one. */
    description: string;
    /** An action under the words, such as an Add button for someone who may add one. */
    action?: ReactNode;
    /** The slot's `data-testid`, for a browser test. */
    testId?: string;
    className?: string;
}

/**
 * What an empty list says, as a grid's `empty` slot: an icon, what the list holds, and who adds to it, with an optional
 * action, such as an Add button for someone who may add one. The words wrap and are centred.
 */
export function EmptyState({ icon: Icon, title, description, action, testId, className }: EmptyStateProps) {
    return (
        <div data-testid={testId} className={cn('flex flex-col items-center gap-2 px-6 py-10 text-center whitespace-normal', className)}>
            <div className="mb-1 flex size-10 items-center justify-center rounded-lg bg-muted">
                <Icon className="size-5" aria-hidden="true" />
            </div>
            <p className="font-medium">{title}</p>
            <p className="max-w-md text-sm text-muted-foreground">{description}</p>
            {action}
        </div>
    );
}
