import { Input } from './input';
import { InputError } from './input-error';
import { Label } from './label';

export interface HintedInputProps {
    /** The input's id, which its label names, and the start of its hint's and error's ids. */
    id: string;
    /** The field's name, shown above it. */
    label: string;
    /** Under the field, which describes it with its error: `<id>-hint` and `<id>-error`. */
    hint: string;
    value: string;
    /** The field's new text, each time it changes. */
    onChange: (value: string) => void;
    /** Why the value was refused: shown under the hint, and the field is marked invalid. */
    error?: string;
    disabled?: boolean;
    maxLength?: number;
}

/**
 * One line of text with its label, the hint that describes it, and its error, as a form's name or reason field. The
 * input is described by the hint and the error, and marked invalid while there is an error.
 */
export function HintedInput({ id, label, hint, value, onChange, error, disabled = false, maxLength }: HintedInputProps) {
    return (
        <div className="grid gap-2">
            <Label htmlFor={id}>{label}</Label>
            <Input
                id={id}
                value={value}
                disabled={disabled}
                maxLength={maxLength}
                aria-describedby={`${id}-hint ${id}-error`}
                aria-invalid={error !== undefined}
                onChange={(event) => {
                    onChange(event.target.value);
                }}
            />
            <p id={`${id}-hint`} className="text-sm text-muted-foreground">
                {hint}
            </p>
            <InputError id={`${id}-error`} message={error} />
        </div>
    );
}
