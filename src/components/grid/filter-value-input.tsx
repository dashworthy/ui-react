import { MAX_RELATIVE_DAYS, parseRelativeDays, relativeDaysValue } from '../../lib/grid/saved-state';
import type { FilterField } from '../../lib/grid/filter-sort-draft';
import { Input } from '../input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../select';

type FilterValueInputProps = {
    /** The field's type: a column type, or `floating` for a floating (date) field. */
    type: FilterField['type'];
    /** The draft value, raw as typed. */
    raw: string;
    onChange: (raw: string) => void;
    /** Pressing Enter in a text box. */
    onSubmit?: () => void;
    disabled?: boolean;
};

/**
 * One condition's value input, by the field's type: Yes/No for a boolean, a
 * number, date or text box otherwise. A floating field takes a date or a
 * rolling "N days ago", kept as `-N days`, which the server resolves.
 */
export function FilterValueInput({ type, raw, onChange, onSubmit, disabled }: FilterValueInputProps) {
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
                    <SelectValue placeholder="Any" />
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
                    <Input
                        type="date"
                        aria-label="Filter value"
                        value={raw}
                        disabled={disabled}
                        onChange={(event) => onChange(event.target.value)}
                        onKeyDown={onKeyDown}
                    />
                )}
            </div>
        );
    }

    return (
        <Input
            type={type === 'number' ? 'number' : type === 'date' || type === 'datetime' ? 'date' : 'text'}
            placeholder="Value"
            aria-label="Filter value"
            value={raw}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={onKeyDown}
        />
    );
}
