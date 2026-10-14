import * as React from 'react'
import { Check } from 'lucide-react'
import { cn } from '@lib/utils'

/** Флажок в стиле приложения: нативный input (клавиатура и label работают), поверх — галочка. */
const Checkbox = React.forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>>(
    ({ className, ...props }, ref) => (
        <span className={cn('relative inline-flex h-4 w-4 shrink-0', className)}>
            <input
                ref={ref}
                type="checkbox"
                className={cn(
                    'peer h-4 w-4 cursor-pointer appearance-none rounded border border-muted-foreground/50 bg-background transition-colors',
                    'checked:border-primary checked:bg-primary hover:border-primary/70',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background',
                    'disabled:cursor-not-allowed disabled:opacity-50'
                )}
                {...props}
            />
            <Check
                strokeWidth={3}
                className="pointer-events-none absolute inset-0 m-auto h-3 w-3 text-primary-foreground opacity-0 transition-opacity peer-checked:opacity-100"
            />
        </span>
    )
)
Checkbox.displayName = 'Checkbox'

export { Checkbox }
