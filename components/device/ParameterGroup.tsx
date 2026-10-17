'use client'

import { ChevronRight } from 'lucide-react'
import type { Localized, ProfileParameter, SectionName } from '@core/models'
import { localize } from '@core/values'
import { useProjectStore, useUIStore } from '@lib/stores'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { ParameterRow } from './ParameterRow'
import { useParameterContext } from './ParameterContext'

interface ParameterGroupProps {
    id: string
    name: Localized
    parameters: ProfileParameter[]
    section: SectionName
    /** Ключ свёрнутости: профиль|раздел|группа. */
    collapseKey: string
    /** Свёрнута, пока пользователь её не раскрыл (большие профили). */
    defaultCollapsed: boolean
}

export function ParameterGroup({ id, name, parameters, section, collapseKey, defaultCollapsed }: ParameterGroupProps) {
    const { t, tp, locale } = useTranslation()
    const { deviceId } = useParameterContext()
    const collapsed = useUIStore((s) => s.collapsedGroups[collapseKey] ?? defaultCollapsed)
    const toggle = useUIStore((s) => s.toggleGroup)

    const edited = useProjectStore((s) => {
        const edits = s.edits[deviceId]
        if (!edits) return 0
        let n = 0
        for (const p of parameters) if (p.key in edits) n++
        return n
    })

    return (
        <section className="border-b last:border-b-0">
            <button
                type="button"
                onClick={() => toggle(collapseKey, defaultCollapsed)}
                aria-expanded={!collapsed}
                className="sticky top-8 z-[5] flex w-full items-center gap-2 bg-background/95 px-4 py-2 text-left backdrop-blur hover:bg-accent/40"
            >
                <ChevronRight
                    className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', !collapsed && 'rotate-90')}
                />
                <span className="min-w-[2.5rem] shrink-0 font-mono text-xs text-muted-foreground">{id}</span>
                <span className="truncate text-sm font-medium">{localize(name, locale)}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{tp('count.parameters', parameters.length)}</span>
                {edited > 0 && (
                    <span className="ml-auto shrink-0 rounded bg-status-warning/20 px-1.5 py-0.5 text-xs text-status-warning">
                        {t('parameter.groupModified', { count: edited })}
                    </span>
                )}
            </button>
            {!collapsed && parameters.map((p) => <ParameterRow key={p.key} parameter={p} section={section} />)}
        </section>
    )
}