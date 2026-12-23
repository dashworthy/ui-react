import { useId } from 'react';
import { MAX_RELATIVE_DAYS, parseRelativeDays, relativeDaysValue } from '../../lib/grid/saved-state';
import type { FilterFieldType } from '../../lib/grid/filter-sort-draft';
import { Input } from '../input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../select';

type FilterValueInputProps = {
    /** The field's type: a column type, or `floating` for a floating (date) field. */
    type: FilterFieldType;
    /** The draft value, raw as typed. */
    raw: string;
    onChange: (raw: string) => void;
    /** Pressing Enter in a text box. */
    onSubmit?: () => void;
    disabled?: boolean;
    /**
     * A kept value the box cannot hold, in words, such as "(none)" for null.
     * A text or number box shows it as its placeholder, a Yes/No select as
     * its own, and a date input, which draws no placeholder, beside it,
     * describing it.
     */
    hint?: string;
};

/** A date input, with a kept value's words drawn beside it, as its description. */
function DateWithHint({ hint, input }: { hint: string | undefined; input: (describedBy: string | undefined) => React.ReactNode }) {
    const id = useId();

    if (hint === undefined) {
        return input(undefined);
    }

    return (
        <div className="flex w-full min-w-0 items-center gap-2">
            {input(id)}
            <span id={id} className="shrink-0 text-sm whitespace-nowrap text-muted-foreground">
                {hint}
            </span>
        </div>
    );
}

/**
 * One condition's value input, by the field's type: Yes/No for a boolean, a
 * number, date or text box otherwise. A floating field takes a date or a
 * rolling "N days ago", kept as `-N days`, which the server resolves.
 */
export function FilterValueInput({ type, raw, onChange, onSubmit, disabled, hint }: FilterValueInputProps) {
    const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing && onSubmit) {
            event.preventDefault();
            onSubmit();
        }
    };

    if (type === 'boolean') {
        return (
            <Select value={raw} onValueChange={onChange} disabled={disabled}>
                <SelectTrigger size="sm" className="w-full" aria-label="Filter value">
                    <SelectValue placeholder={hint ?? 'Any'} />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="1">Yes</SelectItem>
                    <SelectItem value="0">No</SelectItem>
                </SelectContent>
            </Select>
        );
    }

    if (type === 'floating') {
        const days = parseRelativeDays(raw);
        const isRolling = days !== null || raw.startsWith('-');

        return (
            <div className="flex w-full items-center gap-1">
                <Select
                    value={isRolling ? 'days' : 'date'}
                    onValueChange={(mode) => onChange(mode === 'days' ? relativeDaysValue(7) : '')}
                    disabled={disabled}
                >
                    <SelectTrigger size="sm" className="w-28 shrink-0" aria-label="Date kind">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="date">On date</SelectItem>
                        <SelectItem value="days">Days ago</SelectItem>
                    </SelectContent>
                </Select>
                {isRolling ? (
                    <Input
                        type="number"
                        min={1}
                        max={MAX_RELATIVE_DAYS}
                        aria-label="Days ago"
                        value={days ?? ''}
                        disabled={disabled}
                        onChange={(event) =>
                            onChange(event.target.value === '' ? '-' : relativeDaysValue(Number(event.target.value)))
                        }
                        onKeyDown={onKeyDown}
                    />
                ) : (
                    <DateWithHint
                        hint={hint}
                        input={(describedBy) => (
                            <Input
                                type="date"
                                aria-label="Filter value"
                                aria-describedby={describedBy}
                                value={raw}
                                disabled={disabled}
                                onChange={(event) => onChange(event.target.value)}
                                onKeyDown={onKeyDown}
                            />
                        )}
                    />
                )}
            </div>
        );
    }

    const inputType = type === 'number' ? 'number' : type === 'date' || type === 'datetime' ? 'date' : 'text';
    const box = (describedBy: string | undefined) => (
        <Input
            type={inputType}
            placeholder={hint ?? 'Value'}
            aria-label="Filter value"
            aria-describedby={describedBy}
            value={raw}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={onKeyDown}
        />
    );

    return inputType === 'date' ? <DateWithHint hint={hint} input={box} /> : box(undefined);
}
