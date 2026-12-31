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

/**
 * Таблица «по умолчанию / сейчас / новое» для шаблонов и копирования настроек; изменения подсвечены.
 * С onToggle у изменений — отметка «перенести»: снятые (skipped) не применяются.
 */
export function ValuesDiffTable({
    rows,
    valueLabel,
    skipped,
    onToggle,
}: {
    rows: DiffRow[]
    valueLabel: string
    skipped?: ReadonlySet<string>
    onToggle?: (key: string) => void
}) {
    const { t, locale } = useTranslation()
    const show = (p: ProfileParameter | null, v: ParameterValue | undefined) =>
        p && v !== undefined ? formatValue(p, v, locale).text : v === undefined ? '—' : String(v)

    return (
        <div className="min-h-0 overflow-auto rounded-md border">
            <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted/90 text-left text-xs font-medium text-muted-foreground backdrop-blur">
                    <tr>
                        {onToggle && <th className="w-8 px-2 py-1.5" aria-label={t('diff.take')} />}
                        <th className="px-3 py-1.5 font-medium">{t('template.col.parameter')}</th>
                        <th className="px-3 py-1.5 font-medium">{t('template.col.default')}</th>
                        <th className="px-3 py-1.5 font-medium">{t('template.col.current')}</th>
                        <th className="px-3 py-1.5 font-medium">{valueLabel}</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((r) => {
                        const d = r.parameter ? getParameterDefault(r.parameter) : undefined
                        const off = r.status === 'change' && skipped?.has(r.key)
                        return (
                            <tr
                                key={r.key}
                                className={cn(
                                    'border-t border-border/40 align-top',
                                    r.status === 'change' && !off && 'bg-status-warning/10',
                                    off && 'text-muted-foreground',
                                    r.status === 'same' && 'text-muted-foreground',
                                    (r.status === 'missing' || r.status === 'invalid') && 'text-destructive',
                                    r.status === 'connection' && 'text-muted-foreground'
                                )}
                            >
                                {onToggle && (
                                    <td className="px-2 py-1.5">
                                        {r.status === 'change' && (
                                            <input
                                                type="checkbox"
                                                checked={!off}
                                                onChange={() => onToggle(r.key)}
                                                aria-label={t('diff.takeOne', { name: r.parameter ? localize(r.parameter.name, locale) : r.key })}
                                                className="h-3.5 w-3.5 accent-primary"
                                            />
                                        )}
                                    </td>
                                )}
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
