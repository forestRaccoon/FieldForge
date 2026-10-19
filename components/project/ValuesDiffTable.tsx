'use client'

import { getParameterDefault, type ParameterValue, type ProfileParameter } from '@core/models'
import { formatValue, localize } from '@core/values'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'

export type DiffStatus = 'change' | 'same' | 'missing' | 'invalid' | 'connection'

export interface DiffRow {
    key: string
    parameter: ProfileParameter | null
    value: ParameterValue
    current: ParameterValue | undefined
    status: DiffStatus
}

/** Таблица «по умолчанию / сейчас / новое» для шаблонов и копирования настроек; изменения подсвечены. */
export function ValuesDiffTable({ rows, valueLabel }: { rows: DiffRow[]; valueLabel: string }) {
    const { t, locale } = useTranslation()
    const show = (p: ProfileParameter | null, v: ParameterValue | undefined) =>
        p && v !== undefined ? formatValue(p, v, locale).text : v === undefined ? '—' : String(v)

    return (
        <div className="min-h-0 overflow-auto rounded-md border">
            <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted/90 text-left text-[11px] uppercase tracking-wide text-muted-foreground backdrop-blur">
                    <tr>
                        <th className="px-3 py-1.5 font-medium">{t('template.col.parameter')}</th>
                        <th className="px-3 py-1.5 font-medium">{t('template.col.default')}</th>
                        <th className="px-3 py-1.5 font-medium">{t('template.col.current')}</th>
                        <th className="px-3 py-1.5 font-medium">{valueLabel}</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((r) => {
                        const d = r.parameter ? getParameterDefault(r.parameter) : undefined
                        return (
                            <tr
                                key={r.key}
                                className={cn(
                                    'border-t border-border/40 align-top',
                                    r.status === 'change' && 'bg-status-warning/10',
                                    r.status === 'same' && 'text-muted-foreground',
                                    (r.status === 'missing' || r.status === 'invalid') && 'text-destructive',
                                    r.status === 'connection' && 'text-muted-foreground'
                                )}
                            >
                                <td className="px-3 py-1.5">
                                    <div className="truncate">{r.parameter ? localize(r.parameter.name, locale) : r.key}</div>
                                    {(r.status === 'missing' || r.status === 'invalid' || r.status === 'connection') && (
                                        <div className="text-xs">{t(`template.status.${r.status}`)}</div>
                                    )}
                                </td>
                                <td className="px-3 py-1.5 font-mono text-xs">{show(r.parameter, d)}</td>
                                <td className="px-3 py-1.5 font-mono text-xs">{show(r.parameter, r.current)}</td>
                                <td className="px-3 py-1.5 font-mono text-xs font-medium">{show(r.parameter, r.value)}</td>
                            </tr>
                        )
                    })}
                </tbody>
            </table>
        </div>
    )
}
