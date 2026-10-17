'use client'

import { ChevronRight } from 'lucide-react'
import type { Localized } from '@core/models'
import { localize } from '@core/values'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'

interface GroupHeaderProps {
    id: string
    name: Localized
    count: number
    edited: number
    collapsed: boolean
    onToggle: () => void
    className?: string
}

/** Заголовок группы — отдельный элемент виртуального списка, строки группы идут за ним. */
export function GroupHeader({ id, name, count, edited, collapsed, onToggle, className }: GroupHeaderProps) {
    const { t, tp, locale } = useTranslation()
    return (
        <button
            type="button"
            onClick={onToggle}
            aria-expanded={!collapsed}
            className={cn('flex w-full items-center gap-2 border-b bg-background/95 px-4 py-2 text-left backdrop-blur hover:bg-accent/40', className)}
        >
            <ChevronRight className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', !collapsed && 'rotate-90')} />
            <span className="min-w-[2.5rem] shrink-0 font-mono text-xs text-muted-foreground">{id}</span>
            <span className="truncate text-sm font-medium">{localize(name, locale)}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{tp('count.parameters', count)}</span>
            {edited > 0 && (
                <span className="ml-auto shrink-0 rounded bg-status-warning/20 px-1.5 py-0.5 text-xs text-status-warning">
                    {t('parameter.groupModified', { count: edited })}
                </span>
            )}
        </button>
    )
}
