'use client'

import { formatParameterAddress, type ProfileParameter, type SectionName } from '@core/models'
import { localize, localizeOptional } from '@core/values'
import { useUIStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { ParameterCell } from './ParameterCell'
import { useParameterContext } from './ParameterContext'

/** Строки за пределами экрана браузер не отрисовывает — большие профили не тормозят. */
const ROW_STYLE = { contentVisibility: 'auto', containIntrinsicSize: 'auto 44px' } as React.CSSProperties

export const ROW_GRID = 'grid grid-cols-[minmax(4.5rem,7rem)_minmax(4.5rem,7rem)_minmax(0,1fr)_16rem] gap-3'

interface ParameterRowProps {
    parameter: ProfileParameter
    section: SectionName
}

export function ParameterRow({ parameter, section }: ParameterRowProps) {
    const { locale } = useTranslation()
    const { family } = useParameterContext()
    const format = useUIStore((s) => s.addressFormat)

    const address = formatParameterAddress(parameter.address, family, format) ?? '—'
    const name = localize(parameter.name, locale)
    const description = localizeOptional(parameter.description, locale)

    return (
        <div style={ROW_STYLE} className={`${ROW_GRID} items-start border-b border-border/40 px-4 py-1.5 hover:bg-accent/20`}>
            <span className="truncate pt-1.5 font-mono text-xs text-muted-foreground" title={parameter.key}>
                {parameter.key}
            </span>
            <span className="truncate pt-1.5 font-mono text-xs text-muted-foreground/80" title={address}>
                {address}
            </span>
            <div className="min-w-0 pt-1" title={description ? `${name}\n${description}` : name}>
                <div className="truncate text-sm">{name}</div>
                {description && <div className="truncate text-xs text-muted-foreground">{description}</div>}
            </div>
            <ParameterCell parameter={parameter} section={section} />
        </div>
    )
}