'use client'

import { memo } from 'react'
import { Star } from 'lucide-react'
import { formatParameterAddress, type ProfileParameter } from '@core/models'
import { localize, localizeOptional } from '@core/values'
import { useUIStore } from '@lib/stores'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { ParameterCell } from './ParameterCell'
import { useParameterContext } from './ParameterContext'
import type { CellInputs } from './parameter-model'

export const ROW_GRID = 'grid grid-cols-[minmax(4.5rem,7rem)_minmax(4.5rem,7rem)_minmax(0,1fr)_16rem] gap-3'

interface ParameterRowProps extends CellInputs {
    parameter: ProfileParameter
    running: boolean
    favorite: boolean
}

/** memo: при новом значении одного параметра остальные строки не перерисовываются. */
export const ParameterRow = memo(function ParameterRow({ parameter, favorite, ...cell }: ParameterRowProps) {
    const { t, locale } = useTranslation()
    const { family, profileCode } = useParameterContext()
    const format = useUIStore((s) => s.addressFormat)

    const address = formatParameterAddress(parameter.address, family, format) ?? '—'
    const name = localize(parameter.name, locale)
    const description = localizeOptional(parameter.description, locale)
    const starTitle = t(favorite ? 'parameter.favoriteRemove' : 'parameter.favoriteAdd')

    return (
        <div className={`${ROW_GRID} group/row items-start border-b border-border/40 px-4 py-1.5 hover:bg-accent/20`}>
            <span className="flex min-w-0 items-center gap-1 pt-1">
                <button
                    type="button"
                    onClick={() => useUIStore.getState().toggleFavorite(profileCode, parameter.key)}
                    title={starTitle}
                    aria-label={starTitle}
                    aria-pressed={favorite}
                    className={cn(
                        'shrink-0 rounded p-0.5 transition-colors hover:text-status-warning',
                        favorite ? 'text-status-warning' : 'text-muted-foreground/40 opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100'
                    )}
                >
                    <Star className={cn('h-3.5 w-3.5', favorite && 'fill-current')} />
                </button>
                <span className="truncate font-mono text-xs text-muted-foreground" title={parameter.key}>
                    {parameter.key}
                </span>
            </span>
            <span className="truncate pt-1.5 font-mono text-xs text-muted-foreground/80" title={address}>
                {address}
            </span>
            <div className="min-w-0 pt-1" title={description ? `${name}\n${description}` : name}>
                <div className="truncate text-sm">{name}</div>
                {description && <div className="truncate text-xs text-muted-foreground">{description}</div>}
            </div>
            <ParameterCell parameter={parameter} {...cell} />
        </div>
    )
})
