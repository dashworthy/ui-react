import type { JSX, ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { widgetHeightClass } from '../../lib/widgets/heights';
import type { WidgetHeight } from '../../lib/widgets/types';
import type { FetchStatus } from '../../index';
import { ConfirmToView } from '../../index';
import { Skeleton } from '../../index';
import { Card, CardContent, CardHeader, CardTitle } from '../../index';
import { Alert, AlertDescription, AlertTitle } from '../../index';

type Props = {
    title: string;
    height: WidgetHeight;
    /**
     * Where the widget's fetch stands. Anything but `ready` takes the body's
     * place: a skeleton while loading, an alert when failed, and a button to
     * confirm when locked (the endpoint asked for a fresh confirmation, a 423).
     */
    status?: FetchStatus;
    /**
     * Runs the body edge to edge: no side or bottom padding and no gap under
     * the header, so the body touches the card's edges and owns its inset.
     */
    flush?: boolean;
    children: ReactNode;
};

/**
 * The visual shell every widget renderer sits inside.
 *
 * Loading and error states are handled here rather than in each renderer so
 * every widget on a dashboard skeletons and fails the same way, regardless
 * of whether it is a metric, a chart or a datagrid underneath. A locked
 * widget (its endpoint sits behind a step-up the viewer has not passed lately)
 * asks for that confirmation in place of its body. A widget built from
 * several fetches passes their `worst` status, so locked wins over failed,
 * and failed over loading.
 *
 * The height setting sizes the whole card, the same for every widget type.
 * The header holds only the title, truncated to one line, at one fixed
 * height, and the body is a flex column taking whatever is left, so a body
 * fills it with `h-full` or `flex-1` and never pushes the card taller.
 *
 * `flush` is for a body that brings its own inset, like a table in a card:
 * the body starts right under the header's rule and runs to the card's left,
 * right and bottom edges, clipped to its rounded corners. The header is the
 * same either way, and the skeleton and alert keep the usual inset.
 */
export function WidgetFrame({
    title,
    height,
    status = 'ready',
    flush = false,
    children,
}: Props): JSX.Element {
    const inset = (state: ReactNode) =>
        flush ? (
            <div className="flex min-h-0 flex-1 flex-col p-6">{state}</div>
        ) : (
            state
        );

    return (
        <Card
            className={cn(
                widgetHeightClass(height),
                'pt-0',
                flush && 'gap-0 pb-0',
            )}
        >
            <CardHeader className="flex h-14 shrink-0 flex-row items-center justify-between gap-2 border-b">
                <CardTitle
                    className="min-w-0 flex-1 truncate leading-normal"
                    title={title}
                >
                    {title}
                </CardTitle>
            </CardHeader>
            <CardContent
                className={cn(
                    'flex min-h-0 flex-1 flex-col overflow-hidden',
                    flush && 'rounded-b-xl px-0',
                )}
            >
                {status === 'locked'
                    ? inset(<ConfirmToView className="h-full" />)
                    : status === 'failed'
                      ? inset(
                            <Alert variant="destructive">
                                <AlertTitle>{title}</AlertTitle>
                                <AlertDescription>
                                    This widget could not be displayed.
                                </AlertDescription>
                            </Alert>,
                        )
                      : status === 'loading'
                        ? inset(<Skeleton className="h-full w-full" />)
                        : children}
            </CardContent>
        </Card>
    );
}
