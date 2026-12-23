import { ChevronDown } from 'lucide-react';
import { Fragment } from 'react';
import { cn } from '../lib/utils';
import { Button } from './button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from './dropdown-menu';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './tooltip';

export enum ToolbarItemKind {
    Menu = 'menu',
    Button = 'button',
}

export type ToolbarMenuItem = {
    label: string;
    icon?: React.ReactNode;
    run: () => void;
    enabled?: () => boolean;
    /** Styled destructive, and set off by a separator from any item before it. */
    destructive?: boolean;
};

export type ToolbarItem =
    | {
          kind: ToolbarItemKind.Menu;
          label: string;
          icon?: React.ReactNode;
          items: ToolbarMenuItem[];
      }
    | {
          kind: ToolbarItemKind.Button;
          /** Rendered as the tooltip text and the button's aria-label. */
          label: string;
          icon: React.ReactNode;
          run: () => void;
          enabled?: () => boolean;
          /** Its icon and hover take the destructive colour; it stays unfilled. */
          destructive?: boolean;
      };

function isEnabled(item: { enabled?: () => boolean }): boolean {
    return item.enabled ? item.enabled() : true;
}

export function ToolbarIconButton({
    label,
    icon,
    disabled,
    active,
    destructive,
    onClick,
}: {
    label: string;
    icon: React.ReactNode;
    disabled?: boolean;
    active?: boolean;
    destructive?: boolean;
    onClick?: () => void;
}) {
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <Button
                    variant={active ? 'secondary' : 'ghost'}
                    size="sm"
                    aria-label={label}
                    className={cn(
                        destructive &&
                            'text-destructive hover:bg-destructive/10 hover:text-destructive focus-visible:bg-destructive/10 focus-visible:[--button-ring:--alpha(var(--color-destructive)/20%)]',
                    )}
                    disabled={disabled}
                    onClick={onClick}
                >
                    {icon}
                </Button>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    );
}

function ToolbarMenu({
    menu,
    align,
}: {
    menu: Extract<ToolbarItem, { kind: ToolbarItemKind.Menu }>;
    align: 'start' | 'end';
}) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm">
                    {menu.icon}
                    {menu.label}
                    <ChevronDown className="size-4" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align={align}>
                {menu.items.map((item, index) => (
                    <Fragment key={item.label}>
                        {item.destructive &&
                            index > 0 &&
                            !menu.items[index - 1].destructive && (
                                <DropdownMenuSeparator />
                            )}
                        <DropdownMenuItem
                            variant={
                                item.destructive ? 'destructive' : 'default'
                            }
                            disabled={!isEnabled(item)}
                            onSelect={() => item.run()}
                        >
                            {item.icon}
                            {item.label}
                        </DropdownMenuItem>
                    </Fragment>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function ToolbarItemView({
    item,
    align,
}: {
    item: ToolbarItem;
    align: 'start' | 'end';
}) {
    return item.kind === ToolbarItemKind.Menu ? (
        <ToolbarMenu menu={item} align={align} />
    ) : (
        <ToolbarIconButton
            label={item.label}
            icon={item.icon}
            disabled={!isEnabled(item)}
            destructive={item.destructive}
            onClick={() => item.run()}
        />
    );
}

type ToolbarProps = {
    /** Free-form content rendered first in the start (left) group, before startItems, such as a search box. */
    lead?: React.ReactNode;
    /** Config items rendered in the start (left) group. */
    startItems?: ToolbarItem[];
    /** Config items rendered in the end (right) group. */
    endItems?: ToolbarItem[];
    /** Free-form content rendered in the start (left) group, after startItems. */
    start?: React.ReactNode;
    /** Free-form content rendered at the end (right) of the bar, after endItems. */
    end?: React.ReactNode;
    className?: string;
};

export function Toolbar({
    lead,
    startItems = [],
    endItems = [],
    start,
    end,
    className,
}: ToolbarProps) {
    return (
        <TooltipProvider delayDuration={0}>
            <div
                className={cn(
                    'flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/50 p-2',
                    className,
                )}
            >
                <div
                    data-slot="toolbar-start"
                    className="flex min-w-0 flex-wrap items-center gap-2"
                >
                    {lead}
                    {startItems.map((item) => (
                        <ToolbarItemView
                            key={item.label}
                            item={item}
                            align="start"
                        />
                    ))}
                    {start}
                </div>

                <div
                    data-slot="toolbar-end"
                    className="ml-auto flex min-w-0 flex-wrap items-center gap-2"
                >
                    {endItems.map((item) => (
                        <ToolbarItemView
                            key={item.label}
                            item={item}
                            align="end"
                        />
                    ))}
                    {end}
                </div>
            </div>
        </TooltipProvider>
    );
}
