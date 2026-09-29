'use client'

import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import type { ProfileGroup, ProfileParameter } from '@core/models'
import { useTranslation } from '@/messages'
import { cn } from '@lib/utils'
import { ParameterRow } from './ParameterRow'

// =============================================================================
// ТИПЫ
// =============================================================================

interface ParameterGroupProps {
    deviceId: string
    group: ProfileGroup
    parameters: ProfileParameter[]
    editedCount: number
}

// =============================================================================
// КОМПОНЕНТ
// =============================================================================

export function ParameterGroup({
                                   deviceId,
                                   group,
                                   parameters,
                                   editedCount,
                               }: ParameterGroupProps) {
    const { t, locale } = useTranslation()
    const [expanded, setExpanded] = useState(true)

    return (
        <div className="border-b last:border-b-0">
            <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="w-full flex items-center gap-2 px-4 py-2 text-left hover:bg-accent/40 transition-colors"
            >
                <ChevronRight
                    className={cn(
                        'h-4 w-4 transition-transform text-muted-foreground shrink-0',
                        expanded && 'rotate-90'
                    )}
                />

                {/* Номер группы */}
                <span className="font-mono text-xs text-muted-foreground shrink-0 min-w-[2.5rem]">
          {group.id}
        </span>

                <span className="font-medium text-sm truncate">{group.name[locale]}</span>

                <span className="text-xs text-muted-foreground shrink-0">
          ({parameters.length})
        </span>

                {editedCount > 0 && (
                    <span className="ml-auto text-xs px-1.5 py-0.5 rounded bg-status-warning/20 text-status-warning shrink-0">
            {t('parameter.shortModified', { count: editedCount })}
          </span>
                )}
            </button>

            {expanded && (
                <div>
                    {parameters.map((p) => (
                        <ParameterRow key={p.key} deviceId={deviceId} parameter={p} />
                    ))}
                </div>
            )}
        </div>
    )
}