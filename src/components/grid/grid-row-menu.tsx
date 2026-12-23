import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { Ellipsis } from 'lucide-react';
import { Fragment, useId, useRef, useState } from 'react';
import type { ReactElement, SyntheticEvent } from 'react';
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

/** Every item: its highlight is a fill and a full-strength outline, disabled or not. */
const ITEM_CLASS =
    'relative flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:outline-solid data-[highlighted]:[outline-width:2px] data-[highlighted]:-outline-offset-2 data-[highlighted]:outline-foreground [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0';

/** An item that runs: the accent's words when highlighted, and the destructive colour for a destructive one. */
const LIVE_ITEM_CLASS =
    'cursor-default data-[highlighted]:text-accent-foreground data-[variant=destructive]:text-destructive-foreground data-[variant=destructive]:data-[highlighted]:text-destructive-foreground';

/** A disabled item: muted words, highlighted or not. No opacity, which would dim its outline too. */
const DISABLED_ITEM_CLASS = 'cursor-not-allowed text-muted-foreground';

/** A disabled item's reason, beside it. It sets no shadow, translate or animation, which a shadow root would not draw. */
const REASON_CLASS =
    'z-50 max-w-xs rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground [overflow-wrap:anywhere]';

/** Keeps a disabled item from running, from closing the menu, and from closing its reason. */
const stay = (event: SyntheticEvent | Event) => event.preventDefault();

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

/**
 * A disabled item's reason: a tooltip beside the item while the pointer or
 * the focus is on it, opened in the menu's root, and a hidden copy that is
 * the item's description (`id`). A click on the item leaves it showing, and
 * Escape on it closes the menu, as Escape does on any item.
 */
function DisabledReason({
    reason,
    id,
    container,
    onEscape,
    children,
}: {
    reason: string;
    id: string;
    container: ShadowRoot | undefined;
    onEscape: () => void;
    children: ReactElement;
}) {
    // Typed as the trigger's button: Radix sets it to the item it wraps.
    const item = useRef<HTMLButtonElement>(null);

    return (
        <>
            <TooltipPrimitive.Root>
                <TooltipPrimitive.Trigger asChild ref={item}>
                    {children}
                </TooltipPrimitive.Trigger>
                <TooltipPrimitive.Portal container={container}>
                    <TooltipPrimitive.Content
                        data-slot="row-menu-reason"
                        side="left"
                        sideOffset={8}
                        collisionPadding={8}
                        // The reason is the top layer: Escape on it closes the menu too.
                        onEscapeKeyDown={onEscape}
                        // A press on its own item is not outside it. The path holds the item in a shadow root too.
                        onPointerDownOutside={(event) => {
                            if (item.current && event.detail.originalEvent.composedPath().includes(item.current)) {
                                event.preventDefault();
                            }
                        }}
                        className={REASON_CLASS}
                    >
                        {reason}
                    </TooltipPrimitive.Content>
                </TooltipPrimitive.Portal>
            </TooltipPrimitive.Root>
            <span id={id} hidden>
                {reason}
            </span>
        </>
    );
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
 * A disabled item stays in its place and the arrow keys still reach it, as
 * a menu's disabled items do, but no click or key runs it. Its reason, when
 * given, shows in a tooltip while the pointer or the focus is on it, and is
 * the item's description.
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
    const reasonIds = useId();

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
                    <TooltipPrimitive.Provider delayDuration={0}>
                        {entries.map((item, index) => {
                            // A reason that is not text, or is blank, is no reason: a host's bad value never throws.
                            const reason =
                                item.disabled && typeof item.disabledReason === 'string' && item.disabledReason.trim() !== ''
                                    ? item.disabledReason
                                    : undefined;
                            const reasonId = `${reasonIds}-reason-${index}`;
                            const entry = (
                                <DropdownMenuPrimitive.Item
                                    data-variant={item.destructive ? 'destructive' : 'default'}
                                    aria-disabled={item.disabled ? true : undefined}
                                    aria-describedby={reason ? reasonId : undefined}
                                    onPointerDown={item.disabled ? stay : undefined}
                                    onClick={item.disabled ? stay : undefined}
                                    onSelect={item.disabled ? stay : () => item.run(row)}
                                    className={`${ITEM_CLASS} ${item.disabled ? DISABLED_ITEM_CLASS : LIVE_ITEM_CLASS}`}
                                >
                                    {item.icon}
                                    <span className="truncate">{item.label}</span>
                                </DropdownMenuPrimitive.Item>
                            );

                            return (
                                <Fragment key={index}>
                                    {item.destructive && index > 0 && !entries[index - 1].destructive && (
                                        <DropdownMenuPrimitive.Separator className="-mx-1 my-1 h-px bg-border" />
                                    )}
                                    {reason ? (
                                        <DisabledReason
                                            reason={reason}
                                            id={reasonId}
                                            container={container}
                                            onEscape={() => setOpen(false)}
                                        >
                                            {entry}
                                        </DisabledReason>
                                    ) : (
                                        entry
                                    )}
                                </Fragment>
                            );
                        })}
                    </TooltipPrimitive.Provider>
                </DropdownMenuPrimitive.Content>
            </DropdownMenuPrimitive.Portal>
        </DropdownMenuPrimitive.Root>
    );
}
