import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { Ellipsis } from 'lucide-react';
import { Fragment, useRef, useState } from 'react';
import type { FocusStep } from '../../lib/docs/shadow-focus';
import { CONTROL_FOCUS } from '../../lib/grid/control-styles';
import { enterInShadow, moveInShadow, shadowRootOf } from '../../lib/grid/shadow-keys';
import type { GridRow, RowMenuItem } from '../../lib/grid/types';

/** The most characters of a row's label its ⋯ button's name holds: a longer one is cut, with an ellipsis. */
export const ROW_LABEL_MAX_LENGTH = 200;

/** The keys that move between a menu's items, as Radix's menu takes them: no going round. */
const ITEM_STEPS: Partial<Record<string, FocusStep>> = {
    ArrowDown: 'next',
    ArrowUp: 'previous',
    Home: 'first',
    PageUp: 'first',
    End: 'last',
    PageDown: 'last',
};

const ITEM = '[role="menuitem"]:not([data-disabled])';

/** `label` as text, cut to `max` characters with an ellipsis, never through a surrogate pair. A label that is not text never throws. */
function boundedLabel(label: unknown, max: number = ROW_LABEL_MAX_LENGTH): string {
    const text = typeof label === 'string' ? label : String(label ?? '');

    if (text.length <= max) {
        return text;
    }

    const last = text.charCodeAt(max - 1);
    // A high surrogate at the cut would be left without its pair.
    const end = last >= 0xd800 && last <= 0xdbff ? max - 1 : max;

    return `${text.slice(0, end)}…`;
}

export type GridRowMenuProps<Row = GridRow> = {
    row: Row;
    /** What the button is named for: "Actions for <label>". */
    label: string;
    /** The row's items, asked for each time the menu opens. */
    items: (row: Row) => RowMenuItem<Row>[];
};

/**
 * A row's ⋯ button and its menu of the host's items, each run with the row.
 * The button is named "Actions for <label>", and the items are asked for
 * only when the menu opens, so a page of many rows builds none. A
 * destructive item takes the destructive colour, set off by a separator.
 *
 * The menu opens in the root the button is in, a shadow root too, where it
 * moves the keyboard focus itself (see shadow-keys). It is not modal: Radix's
 * focus trap and scroll lock work on the document, not in a shadow root.
 */
export function GridRowMenu<Row = GridRow>({ row, label, items }: GridRowMenuProps<Row>) {
    const trigger = useRef<HTMLButtonElement>(null);
    // Whether the menu was opened from the keyboard, which puts the focus on its first item.
    const fromKeyboard = useRef(false);
    const [open, setOpen] = useState(false);
    const [container, setContainer] = useState<ShadowRoot | undefined>(undefined);
    const entries = open ? items(row) : [];

    return (
        <DropdownMenuPrimitive.Root
            modal={false}
            open={open}
            onOpenChange={(next) => {
                if (next) {
                    setContainer(shadowRootOf(trigger.current) ?? undefined);
                }

                setOpen(next);
            }}
        >
            <DropdownMenuPrimitive.Trigger asChild>
                <button
                    ref={trigger}
                    type="button"
                    aria-label={`Actions for ${boundedLabel(label)}`}
                    onPointerDown={() => {
                        fromKeyboard.current = false;
                    }}
                    onKeyDown={() => {
                        fromKeyboard.current = true;
                    }}
                    className={`inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground ${CONTROL_FOCUS}`}
                >
                    <Ellipsis className="size-4" aria-hidden="true" />
                </button>
            </DropdownMenuPrimitive.Trigger>
            <DropdownMenuPrimitive.Portal container={container}>
                <DropdownMenuPrimitive.Content
                    align="end"
                    sideOffset={4}
                    onKeyDownCapture={(event) => moveInShadow(event, ITEM_STEPS, ITEM, false)}
                    onFocus={(event) =>
                        enterInShadow(event, (menu) => (fromKeyboard.current ? menu.querySelector<HTMLElement>(ITEM) : null))
                    }
                    className="z-50 max-w-xs min-w-[8rem] overflow-hidden rounded-md border-solid [border-width:1px] border-border bg-popover p-1 text-popover-foreground [box-shadow:0_4px_6px_-1px_rgb(0_0_0/0.1),0_2px_4px_-2px_rgb(0_0_0/0.1)]"
                >
                    {entries.map((item, index) => (
                        <Fragment key={index}>
                            {item.destructive && index > 0 && !entries[index - 1].destructive && (
                                <DropdownMenuPrimitive.Separator className="-mx-1 my-1 h-px bg-border" />
                            )}
                            <DropdownMenuPrimitive.Item
                                data-variant={item.destructive ? 'destructive' : 'default'}
                                onSelect={() => item.run(row)}
                                className="relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[highlighted]:outline-solid data-[highlighted]:[outline-width:2px] data-[highlighted]:-outline-offset-2 data-[highlighted]:outline-foreground data-[variant=destructive]:text-destructive-foreground data-[variant=destructive]:data-[highlighted]:text-destructive-foreground [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0"
                            >
                                {item.icon}
                                <span className="truncate">{item.label}</span>
                            </DropdownMenuPrimitive.Item>
                        </Fragment>
                    ))}
                </DropdownMenuPrimitive.Content>
            </DropdownMenuPrimitive.Portal>
        </DropdownMenuPrimitive.Root>
    );
}
