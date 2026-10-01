import { Label } from '@components/ui/label'
import { cn } from '@lib/utils'

interface FormFieldProps {
    label?: string
    htmlFor?: string
    hint?: React.ReactNode
    error?: string
    className?: string
    children: React.ReactNode
}

/** Подпись, поле, а под ним — ошибка (если есть) или подсказка. */
export function FormField({ label, htmlFor, hint, error, className, children }: FormFieldProps) {
    return (
        <div className={cn('space-y-1.5', className)}>
            {label && <Label htmlFor={htmlFor}>{label}</Label>}
            {children}
            {error ? (
                <p className="text-xs text-destructive">{error}</p>
            ) : hint ? (
                <div className="text-xs text-muted-foreground">{hint}</div>
            ) : null}
        </div>
    )
}