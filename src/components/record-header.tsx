import type { ReactNode } from 'react';

import { cn } from '../lib/utils';

export interface RecordHeaderProps {
    /** The record's name, the page's heading (`h1`). */
    title: string;
    /** Beside the name, such as a Retired badge. */
    badge?: ReactNode;
    /** Under the name, in grey, such as its latest version and who saved it and when. */
    description: string;
    /** At the right, or under the name on a narrow screen, such as Retire or New version. */
    actions: ReactNode;
    className?: string;
}

/**
 * A record page's heading row: the name as the page's heading, with a badge beside it, such as Retired; a line in grey
 * below, such as its latest version and who saved it and when; and its actions at the right, which wrap under the name
 * on a narrow screen.
 */
export function RecordHeader({ title, badge, description, actions, className }: RecordHeaderProps) {
    return (
        <header className={cn('flex flex-wrap items-start justify-between gap-3', className)}>
            <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                    <h1 className="m-0 text-xl font-semibold">{title}</h1>
                    {badge}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{description}</p>
            </div>
            <div className="flex flex-wrap gap-2">{actions}</div>
        </header>
    );
}
