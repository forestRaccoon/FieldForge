'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { GitCompareArrows, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import {
    getParameterDefault,
    isConnectionParameter,
    isReadable,
    type ParameterValue,
    type ProfileParameter,
} from '@core/models'
import { formatValue, localize, valuesEqual } from '@core/values'
import { runtimeApi } from '@lib/api'
import { getDeviceProfile, useDevice, useDeviceConnected, useProjectStore } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'

interface DriftDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    deviceId: string
}

interface DriftRow {
    parameter: ProfileParameter
    /** Значение из сохранённого проекта; fromDefault — в проекте не было, взято значение по умолчанию профиля. */
    project: ParameterValue
    fromDefault: boolean
    device: ParameterValue
}

const NO_ROWS: DriftRow[] = []

type Phase = { kind: 'reading' } | { kind: 'done'; rows: DriftRow[]; same: number; unread: number } | { kind: 'failed' }

/**
 * Сверка привода с проектом: конфигурация читается с устройства и сравнивается с сохранённым проектом
 * (непрочитанное раньше — со значением по умолчанию). Прочитанное остаётся на экране и при сохранении
 * станет проектным; отмеченные строки можно вернуть — появятся правки, запись — кнопкой «Записать».
 */
export function DriftDialog({ open, onOpenChange, deviceId }: DriftDialogProps) {
    const { t, locale } = useTranslation()
    const showError = useErrorToast()
    const device = useDevice(deviceId)
    const connected = useDeviceConnected(deviceId)
    const [phase, setPhase] = useState<Phase>({ kind: 'reading' })
    const [restore, setRestore] = useState<Set<string>>(new Set())

    // Чтение — один раз при открытии; повторные рендеры (опрос, правки) его не перезапускают
    const started = useRef(false)
    useEffect(() => {
        if (!open) {
            started.current = false
            return
        }
        if (started.current || !connected) return
        started.current = true
        const controller = new AbortController()
        setPhase({ kind: 'reading' })
        runtimeApi
            .read(deviceId, { section: 'configuration' }, controller.signal)
            .then((result) => {
                const store = useProjectStore.getState()
                store.mergeValues(deviceId, result.values, result.errors)
                // Профиль — после чтения: варианты (масштаб, заводское значение) зависят от прочитанного
                const s = useProjectStore.getState()
                const profile = getDeviceProfile(s, deviceId)
                const saved = s.project?.devices.find((d) => d.id === deviceId)?.values ?? {}
                if (!profile) return setPhase({ kind: 'failed' })

                const rows: DriftRow[] = []
                let same = 0
                let unread = 0
                for (const p of profile.configuration.parameters) {
                    if (!isReadable(p)) continue
                    const live = result.values[p.key]?.value
                    if (live === undefined) {
                        unread++
                        continue
                    }
                    const stored = saved[p.key]
                    const project = stored ?? getParameterDefault(p)
                    if (project === undefined) continue // в проекте нет и заводское зависит от модели — сравнивать не с чем
                    if (valuesEqual(p, project, live)) same++
                    else rows.push({ parameter: p, project, fromDefault: stored === undefined, device: live })
                }
                setRestore(new Set(rows.filter((r) => !isConnectionParameter(r.parameter)).map((r) => r.parameter.key)))
                setPhase({ kind: 'done', rows, same, unread })
            })
            .catch((e) => {
                if (controller.signal.aborted) return
                showError(e)
                setPhase({ kind: 'failed' })
            })
        return () => controller.abort()
    }, [open, connected, deviceId, showError])

    const rows = phase.kind === 'done' ? phase.rows : NO_ROWS
    const selectable = useMemo(() => rows.filter((r) => !isConnectionParameter(r.parameter)), [rows])

    if (!device) return null

    function toggle(key: string) {
        setRestore((prev) => {
            const next = new Set(prev)
            if (next.has(key)) next.delete(key)
            else next.add(key)
            return next
        })
    }

    function apply() {
        const store = useProjectStore.getState()
        let n = 0
        for (const r of rows) {
            if (!restore.has(r.parameter.key)) continue
            store.commitEdit(deviceId, r.parameter, r.project)
            n++
        }
        toast.success(t('drift.restored', { count: n }))
        onOpenChange(false)
    }

    const show = (p: ProfileParameter, v: ParameterValue) => formatValue(p, v, locale).text

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-3xl">
                <DialogHeader>
                    <DialogTitle>{t('drift.title')}</DialogTitle>
                    <DialogDescription>{t('drift.text')}</DialogDescription>
                </DialogHeader>

                {!connected ? (
                    <p className="py-4 text-sm text-muted-foreground">{t('drift.noConnection')}</p>
                ) : phase.kind === 'reading' ? (
                    <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {t('drift.reading')}
                    </div>
                ) : phase.kind === 'failed' ? (
                    <p className="py-4 text-sm text-destructive">{t('drift.failed')}</p>
                ) : (
                    <div className="flex min-h-0 flex-col gap-3">
                        <p className="text-xs text-muted-foreground">
                            {t('drift.summary', { differ: rows.length, same: phase.same, unread: phase.unread })}
                        </p>
                        {rows.length === 0 ? (
                            <p className="py-2 text-sm text-status-online">{t('drift.clean')}</p>
                        ) : (
                            <div className="min-h-0 overflow-auto rounded-md border">
                                <table className="w-full text-sm">
                                    <thead className="sticky top-0 bg-muted/90 text-left text-[11px] uppercase tracking-wide text-muted-foreground backdrop-blur">
                                        <tr>
                                            <th className="w-8 px-3 py-1.5">
                                                <input
                                                    type="checkbox"
                                                    aria-label={t('drift.restoreAll')}
                                                    checked={selectable.length > 0 && restore.size === selectable.length}
                                                    onChange={(e) =>
                                                        setRestore(new Set(e.target.checked ? selectable.map((r) => r.parameter.key) : []))
                                                    }
                                                />
                                            </th>
                                            <th className="px-3 py-1.5 font-medium">{t('template.col.parameter')}</th>
                                            <th className="px-3 py-1.5 font-medium">{t('drift.col.project')}</th>
                                            <th className="px-3 py-1.5 font-medium">{t('drift.col.device')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {rows.map((r) => {
                                            const conn = isConnectionParameter(r.parameter)
                                            const on = restore.has(r.parameter.key)
                                            return (
                                                <tr key={r.parameter.key} className={cn('border-t border-border/40 align-top', on && 'bg-status-warning/10')}>
                                                    <td className="px-3 py-1.5">
                                                        <input
                                                            type="checkbox"
                                                            checked={on}
                                                            disabled={conn}
                                                            title={conn ? t('drift.connection') : undefined}
                                                            aria-label={localize(r.parameter.name, locale)}
                                                            onChange={() => toggle(r.parameter.key)}
                                                        />
                                                    </td>
                                                    <td className="px-3 py-1.5">
                                                        <div className="truncate">{localize(r.parameter.name, locale)}</div>
                                                        {conn && <div className="text-xs text-muted-foreground">{t('drift.connection')}</div>}
                                                    </td>
                                                    <td className="px-3 py-1.5 font-mono text-xs">
                                                        {show(r.parameter, r.project)}
                                                        {r.fromDefault && (
                                                            <span className="ml-1 font-sans text-muted-foreground">({t('drift.default')})</span>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-1.5 font-mono text-xs font-medium">{show(r.parameter, r.device)}</td>
                                                </tr>
                                            )
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                <DialogFooter className="gap-2 sm:gap-0">
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        {t('drift.keep')}
                    </Button>
                    <Button onClick={apply} disabled={phase.kind !== 'done' || restore.size === 0}>
                        <GitCompareArrows className="h-4 w-4" />
                        {t('drift.restore', { count: restore.size })}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
