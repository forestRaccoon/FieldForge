'use client'

import { cn } from '@lib/utils'

/** Кнопка-состояние имитатора с лампой: «Работа» (зелёная), «Авария» (красная). */
export function StateToggle({ tone, pressed, onClick, children }: { tone: 'online' | 'error'; pressed: boolean; onClick: () => void; children: React.ReactNode }) {
    return (
        <button
            type="button"
            aria-pressed={pressed}
            onClick={onClick}
            className={cn(
                'flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70',
                pressed
                    ? tone === 'online'
                        ? 'border-status-online/50 bg-status-online/15 text-status-online'
                        : 'border-status-error/50 bg-status-error/15 text-status-error'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
            )}
        >
            <span className={cn('h-1.5 w-1.5 rounded-full', pressed ? (tone === 'online' ? 'bg-status-online' : 'bg-status-error') : 'bg-status-disabled')} />
            {children}
        </button>
    )
}
