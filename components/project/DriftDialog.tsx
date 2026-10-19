'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { GitCompareArrows, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { isConnectionParameter, type ParameterValue, type ProfileParameter } from '@core/models'
import { diffConfiguration, formatValue, localize, type DriftRow } from '@core/values'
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

const NO_ROWS: DriftRow[] = []

type Phase = { kind: 'reading' } | { kind: 'done'; rows: DriftRow[]; same: number; unread: number } | { kind: 'failed' }

/** Прочитанное с устройства → сверка с проектом. Общая для диалога и фоновой сверки при подключении. */
export async function checkDrift(deviceId: string, background: boolean, signal?: AbortSignal) {
    const result = await runtimeApi.read(deviceId, { section: 'configuration', background }, signal)
    const store = useProjectStore.getState()
    store.mergeValues(deviceId, result.values, result.errors)
    // Профиль — после чтения: варианты (масштаб, заводское значение) зависят от прочитанного
    const s = useProjectStore.getState()
    const profile = getDeviceProfile(s, deviceId)
    if (!profile) return null
    const saved = s.project?.devices.find((d) => d.id === deviceId)?.values ?? {}
    const read = Object.fromEntries(Object.entries(result.values).map(([k, v]) => [k, v.value]))
    const drift = diffConfiguration(profile, saved, read)
    // Значок на схеме — без изменённого автонастройкой: эти отличия ожидаемы
    s.setDrift(deviceId, drift.rows.filter((r) => !r.parameter.autotune).map((r) => r.parameter.key))
    return drift
}

/**
 * Сверка привода с проектом: конфигурация читается с устройства и сравнивается с сохранённым проектом
 * (непрочитанное раньше — со значением по умолчанию). Прочитанное остаётся на экране и при сохранении
 * станет проектным; отмеченные строки можно вернуть — появятся правки, запись — кнопкой «Записать».
 */
export function DriftDialog({ open, onOpenChange, deviceId }: DriftDialogProps) {
    const { t } = useTranslation()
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
        checkDrift(deviceId, false, controller.signal)
            .then((drift) => {
                if (!drift) return setPhase({ kind: 'failed' })
                // По умолчанию отмечено всё, кроме параметров связи и изменённого автонастройкой
                setRestore(
                    new Set(
                        drift.rows
                            .filter((r) => !isConnectionParameter(r.parameter) && !r.parameter.autotune)
                            .map((r) => r.parameter.key)
                    )
                )
                setPhase({ kind: 'done', ...drift })
            })
            .catch((e) => {
                if (controller.signal.aborted) return
                showError(e)
                setPhase({ kind: 'failed' })
            })
        return () => controller.abort()
    }, [open, connected, deviceId, showError])

    const rows = phase.kind === 'done' ? phase.rows : NO_ROWS
    const main = useMemo(() => rows.filter((r) => !r.parameter.autotune), [rows])
    const tuned = useMemo(() => rows.filter((r) => r.parameter.autotune), [rows])

    if (!device) return null

    function toggle(key: string) {
        setRestore((prev) => {
            const next = new Set(prev)
            if (next.has(key)) next.delete(key)
            else next.add(key)
            return next
        })
    }

    function keep() {
        // Пользователь оставил значения устройства: расхождение разобрано, значок снимается
        if (phase.kind === 'done') useProjectStore.getState().setDrift(deviceId, null)
        onOpenChange(false)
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
                    <div className="flex min-h-0 flex-col gap-3 overflow-auto">
                        <p className="text-xs text-muted-foreground">
                            {t('drift.summary', { differ: rows.length, same: phase.same, unread: phase.unread })}
                        </p>
                        {rows.length === 0 && <p className="py-2 text-sm text-status-online">{t('drift.clean')}</p>}
                        {main.length > 0 && <DriftTable rows={main} restore={restore} setRestore={setRestore} toggle={toggle} />}
                        {tuned.length > 0 && (
                            <>
                                <div>
                                    <div className="text-sm font-medium">{t('drift.autotune')}</div>
                                    <div className="text-xs text-muted-foreground">{t('drift.autotuneHint')}</div>
                                </div>
                                <DriftTable rows={tuned} restore={restore} setRestore={setRestore} toggle={toggle} />
                            </>
                        )}
                    </div>
                )}

                <DialogFooter className="gap-2 sm:gap-0">
                    <Button variant="outline" onClick={keep}>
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

function DriftTable({
    rows,
    restore,
    setRestore,
    toggle,
}: {
    rows: DriftRow[]
    restore: Set<string>
    setRestore: (update: (prev: Set<string>) => Set<string>) => void
    toggle: (key: string) => void
}) {
    const { t, locale } = useTranslation()
    const selectable = rows.filter((r) => !isConnectionParameter(r.parameter))
    const all = selectable.length > 0 && selectable.every((r) => restore.has(r.parameter.key))
    const show = (p: ProfileParameter, v: ParameterValue) => formatValue(p, v, locale).text

    return (
        <div className="rounded-md border">
            <table className="w-full text-sm">
                <thead className="bg-muted/90 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                    <tr>
                        <th className="w-8 px-3 py-1.5">
                            <input
                                type="checkbox"
                                aria-label={t('drift.restoreAll')}
                                checked={all}
                                disabled={selectable.length === 0}
                                onChange={() =>
                                    setRestore((prev) => {
                                        const next = new Set(prev)
                                        for (const r of selectable) {
                                            if (all) next.delete(r.parameter.key)
                                            else next.add(r.parameter.key)
                                        }
                                        return next
                                    })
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
                                    {r.fromDefault && <span className="ml-1 font-sans text-muted-foreground">({t('drift.default')})</span>}
                                </td>
                                <td className="px-3 py-1.5 font-mono text-xs font-medium">{show(r.parameter, r.device)}</td>
                            </tr>
                        )
                    })}
                </tbody>
            </table>
        </div>
    )
}
