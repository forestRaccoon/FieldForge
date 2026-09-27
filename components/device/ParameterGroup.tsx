'use client'

import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import type { ProfileGroup, ProfileParameter } from '@core/models'
import { cn } from '@lib/utils'
import { ParameterRow } from './ParameterRow'

interface ParameterGroupProps {
    deviceId: string
    group: ProfileGroup
    parameters: ProfileParameter[]
    /** Сколько параметров в группе изменено (для индикатора). */
    editedCount: number
}

export function ParameterGroup({
                                   deviceId,
                                   group,
                                   parameters,
                                   editedCount,
                               }: ParameterGroupProps) {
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
                        'h-4 w-4 transition-transform text-muted-foreground',
                        expanded && 'rotate-90'
                    )}
                />

                <span className="font-medium text-sm">{group.name.ru}</span>

                <span className="text-xs text-muted-foreground">
          ({parameters.length})
        </span>

                {editedCount > 0 && (
                    <span className="ml-auto text-xs px-1.5 py-0.5 rounded bg-status-warning/20 text-status-warning">
            {editedCount} изм.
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