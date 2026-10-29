import type { JSX } from 'react';
import { useUiAdapter } from '../adapter';
import { cn } from '../lib/utils';
import { Button } from './button';

/**
 * What a visualization shows in place of its contents when its endpoint asked
 * for a fresh confirmation (a 423). Nothing navigates until the person asks:
 * the button goes to the confirm page, which brings them back to this page.
 * The host's adapter names the confirm page; when it has none, the button is
 * hidden, not left dead.
 */
export function ConfirmToView({
    className,
}: {
    className?: string;
}): JSX.Element {
    const { confirm } = useUiAdapter();

    return (
        <div
            className={cn(
                'flex flex-col items-center justify-center gap-2 text-center',
                className,
            )}
        >
            <p className="text-sm text-muted-foreground">
                Confirm your password to see this.
            </p>
            {confirm.available && (
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => confirm.open()}
                >
                    Confirm password
                </Button>
            )}
        </div>
    );
}
