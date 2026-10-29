import { ChevronDown } from 'lucide-react';
import type { FormEvent } from 'react';
import { useState } from 'react';
import { InputError } from '../input-error';
import type { DatagridView } from '../../lib/grid/datagrid-views';
import type { GridViews } from '../../lib/grid/use-grid-views';
import type { NameResult } from '../../adapter';
import { Button } from '../button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../dropdown-menu';
import { Input } from '../input';
import { Label } from '../label';
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip';

/** The radio value of the built-in view: the page's own setup. */
const DEFAULT_VALUE = 'default';

type GridViewPickerProps = {
    /** The grid's saved views and the actions on them, from `useGridViews`. */
    views: GridViews;
};

type NameDialog = 'save-as' | 'rename' | null;

/**
 * The saved-views menu on a page grid's toolbar: "View: <name>", with a dot
 * while the grid differs from that view. It lists the built-in, read-only
 * Default (the page's own setup), then the person's views with a star on
 * their default, and the actions on the applied view. Saving is explicit, and
 * picking another view while the grid has unsaved changes asks first.
 */
export function GridViewPicker({ views: grid }: GridViewPickerProps) {
    const [nameDialog, setNameDialog] = useState<NameDialog>(null);
    const [confirmingDelete, setConfirmingDelete] = useState(false);
    /** A view picked while the grid had unsaved changes, held until the person confirms. */
    const [pendingSwitch, setPendingSwitch] = useState<{
        view: DatagridView | null;
    } | null>(null);

    const { activeView, isDirty, busy } = grid;
    const activeName = activeView?.name ?? 'Default';

    // Switching from unsaved changes asks first; a clean grid switches at once.
    const pick = (value: string) => {
        const view =
            value === DEFAULT_VALUE
                ? null
                : (grid.views.find((v) => String(v.id) === value) ?? null);

        if (isDirty) {
            setPendingSwitch({ view });
        } else {
            grid.select(view);
        }
    };

    return (
        <>
            <DropdownMenu>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="max-w-48 sm:max-w-xs"
                                data-testid="grid-view-picker"
                            >
                                <span className="truncate">
                                    View: {activeName}
                                </span>
                                {isDirty && (
                                    <>
                                        <span
                                            aria-hidden="true"
                                            className="text-primary"
                                        >
                                            •
                                        </span>
                                        <span className="sr-only">
                                            (unsaved changes)
                                        </span>
                                    </>
                                )}
                                <ChevronDown className="size-4" />
                            </Button>
                        </DropdownMenuTrigger>
                    </TooltipTrigger>
                    <TooltipContent>Saved views</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="end" className="min-w-56">
                    <DropdownMenuLabel>Views</DropdownMenuLabel>
                    <DropdownMenuRadioGroup
                        value={
                            activeView ? String(activeView.id) : DEFAULT_VALUE
                        }
                        onValueChange={pick}
                    >
                        <DropdownMenuRadioItem
                            value={DEFAULT_VALUE}
                            disabled={busy}
                        >
                            Default
                        </DropdownMenuRadioItem>
                        {grid.views.map((view) => (
                            <DropdownMenuRadioItem
                                key={view.id}
                                value={String(view.id)}
                                disabled={busy}
                            >
                                <span className="truncate">{view.name}</span>
                                {view.is_default && (
                                    <>
                                        <span
                                            aria-hidden="true"
                                            className="ml-auto text-yellow-500"
                                        >
                                            ★
                                        </span>
                                        <span className="sr-only">
                                            (default)
                                        </span>
                                    </>
                                )}
                            </DropdownMenuRadioItem>
                        ))}
                    </DropdownMenuRadioGroup>
                    <DropdownMenuSeparator />
                    {activeView && isDirty && (
                        <DropdownMenuItem
                            disabled={busy}
                            onSelect={() => void grid.save()}
                        >
                            Save
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                        disabled={busy}
                        onSelect={() => setNameDialog('save-as')}
                    >
                        Save as new view…
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        disabled={busy || !isDirty}
                        onSelect={() => grid.reset()}
                    >
                        Reset
                    </DropdownMenuItem>
                    {activeView && (
                        <>
                            <DropdownMenuItem
                                disabled={busy}
                                onSelect={() => setNameDialog('rename')}
                            >
                                Rename…
                            </DropdownMenuItem>
                            {activeView.is_default ? (
                                <DropdownMenuItem
                                    disabled={busy}
                                    onSelect={() => void grid.clearDefault()}
                                >
                                    Clear default
                                </DropdownMenuItem>
                            ) : (
                                <DropdownMenuItem
                                    disabled={busy}
                                    onSelect={() => void grid.makeDefault()}
                                >
                                    Make default
                                </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                variant="destructive"
                                disabled={busy}
                                onSelect={() => setConfirmingDelete(true)}
                            >
                                Delete
                            </DropdownMenuItem>
                        </>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>

            <ViewNameDialog
                key={nameDialog ?? 'closed'}
                open={nameDialog !== null}
                title={
                    nameDialog === 'rename' ? 'Rename view' : 'Save as new view'
                }
                description={
                    nameDialog === 'rename'
                        ? undefined
                        : 'Saves the grid’s filters, sorting, columns and page size under a name.'
                }
                submitLabel={nameDialog === 'rename' ? 'Rename' : 'Save'}
                originalName={
                    nameDialog === 'rename' ? activeView?.name : undefined
                }
                busy={busy}
                onOpenChange={(open) => {
                    if (!open) {
                        setNameDialog(null);
                    }
                }}
                onSubmit={(name) =>
                    nameDialog === 'rename'
                        ? grid.rename(name)
                        : grid.saveAs(name)
                }
            />

            <Dialog
                open={pendingSwitch !== null}
                onOpenChange={(open) => {
                    if (!open) {
                        setPendingSwitch(null);
                    }
                }}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Discard unsaved changes?</DialogTitle>
                        <DialogDescription>
                            Your changes to {activeName} will be lost.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="gap-2">
                        <DialogClose asChild>
                            <Button variant="secondary">Cancel</Button>
                        </DialogClose>
                        <Button
                            variant="destructive"
                            onClick={() => {
                                if (pendingSwitch) {
                                    grid.select(pendingSwitch.view);
                                }

                                setPendingSwitch(null);
                            }}
                        >
                            Discard
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog
                open={confirmingDelete && activeView !== null}
                onOpenChange={setConfirmingDelete}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Delete “{activeName}”?</DialogTitle>
                        <DialogDescription>
                            The grid goes back to its Default view.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="gap-2">
                        <DialogClose asChild>
                            <Button variant="secondary">Cancel</Button>
                        </DialogClose>
                        <Button
                            variant="destructive"
                            disabled={busy}
                            onClick={async () => {
                                await grid.remove();
                                setConfirmingDelete(false);
                            }}
                        >
                            Delete
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

type ViewNameDialogProps = {
    open: boolean;
    title: string;
    description?: string;
    submitLabel: string;
    /** The current name when renaming; an unchanged name cannot be submitted. */
    originalName?: string;
    busy: boolean;
    onOpenChange: (open: boolean) => void;
    onSubmit: (name: string) => Promise<NameResult>;
};

/**
 * Asks for a view's name, showing the server's message under the field when
 * it refuses the name. Any other failure was toasted, and the dialog stays
 * open so the person can try again. It cannot be dismissed while a request
 * is in flight, so a refused name always has a field to show under.
 */
function ViewNameDialog({
    open,
    title,
    description,
    submitLabel,
    originalName,
    busy,
    onOpenChange,
    onSubmit,
}: ViewNameDialogProps) {
    const [name, setName] = useState(originalName ?? '');
    const [error, setError] = useState<string | null>(null);

    const trimmed = name.trim();
    const canSubmit =
        trimmed.length > 0 && trimmed !== (originalName ?? '').trim() && !busy;

    const handleOpenChange = (next: boolean) => {
        if (next || !busy) {
            onOpenChange(next);
        }
    };

    const handleSubmit = async (event: FormEvent) => {
        event.preventDefault();

        if (!canSubmit) {
            return;
        }

        const result = await onSubmit(trimmed);

        if (result.saved) {
            onOpenChange(false);
        } else {
            setError(result.nameError);
        }
    };

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent>
                <form onSubmit={handleSubmit} className="grid gap-4">
                    <DialogHeader>
                        <DialogTitle>{title}</DialogTitle>
                        {description && (
                            <DialogDescription>{description}</DialogDescription>
                        )}
                    </DialogHeader>
                    <div className="grid gap-2">
                        <Label htmlFor="grid-view-name">Name</Label>
                        <Input
                            id="grid-view-name"
                            name="grid-view-name"
                            value={name}
                            maxLength={100}
                            autoComplete="off"
                            autoFocus
                            onChange={(event) => {
                                setName(event.target.value);
                                setError(null);
                            }}
                        />
                        <InputError message={error ?? undefined} />
                    </div>
                    <DialogFooter className="gap-2">
                        <DialogClose asChild>
                            <Button
                                type="button"
                                variant="secondary"
                                disabled={busy}
                            >
                                Cancel
                            </Button>
                        </DialogClose>
                        <Button type="submit" disabled={!canSubmit}>
                            {submitLabel}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
