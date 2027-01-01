import { cn } from '@lib/utils'

/** Выбор одного из нескольких вариантов: кнопки в одну строку (radiogroup). */
export function Segmented<V extends string>({
    label,
    value,
    options,
    onChange,
}: {
    label: string
    value: V
    options: { value: V; label: string }[]
    onChange: (value: V) => void
}) {
    return (
        <div role="radiogroup" aria-label={label} className="flex rounded-md border bg-muted p-0.5">
            {options.map((o) => (
                <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={value === o.value}
                    onClick={() => onChange(o.value)}
                    className={cn(
                        'rounded-[5px] px-3 py-1 text-sm transition-colors',
                        value === o.value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                    )}
                >
                    {o.label}
                </button>
            ))}
        </div>
    )
}
