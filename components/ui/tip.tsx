import { cn } from '@lib/utils'

const SIDES = {
    right: 'left-full top-1/2 ml-2 -translate-y-1/2',
    top: 'bottom-full left-1/2 mb-2 -translate-x-1/2',
    bottom: 'top-full left-1/2 mt-2 -translate-x-1/2',
} as const

/**
 * Подпись к значку: при наведении и при фокусе с клавиатуры. Родителю — классы `group/tip relative`.
 * Для чтения с экрана у родителя свой aria-label: подпись скрыта от них.
 */
export function Tip({ label, side = 'top' }: { label: string; side?: keyof typeof SIDES }) {
    return (
        <span
            aria-hidden
            className={cn(
                'pointer-events-none absolute z-50 max-w-72 truncate whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-xs font-normal text-popover-foreground opacity-0 shadow-float transition-opacity',
                'group-hover/tip:opacity-100 group-hover/tip:delay-300 group-focus-visible/tip:opacity-100',
                // Меню кнопки открыто — подпись не перекрывает его
                'group-aria-expanded/tip:hidden',
                SIDES[side]
            )}
        >
            {label}
        </span>
    )
}
