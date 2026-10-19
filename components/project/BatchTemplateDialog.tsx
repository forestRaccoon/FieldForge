'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Layers, Loader2, MinusCircle, XCircle } from 'lucide-react'
import { formatDeviceAddress, parseProfileKey, type ParameterValue, type ProjectDevice } from '@core/models'
import { valuesEqual } from '@core/values'
import { catalogApi, runtimeApi, type ConfigTemplate } from '@lib/api'
import {
    confirmAction,
    getDeviceParameter,
    getDeviceProfile,
    getLines,
    isDeviceConnected,
    useDeviceProfile,
    useProjectStore,
} from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { describeError } from '@lib/i18n/errors'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { FormField } from '@components/setup/FormField'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { countRows, templateRows } from './device-values'

interface BatchTemplateDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    /** Устройство, с которого открыт диалог: определяет модель. */
    deviceId: string
    /** Выделенные на схеме устройства — отмечены по умолчанию. */
    selection: string[]
}

interface Outcome {
    status: 'ok' | 'partial' | 'failed' | 'skipped'
    written: number
    failed: number
    message?: string
}

const NO_DEVICES: ProjectDevice[] = []

/**
 * Шаблон — в несколько устройств одной модели: предпросмотр по каждому, запись по очереди, отчёт.
 * Параметры связи не пишутся никогда (их нет в шаблонах, а в старых шаблонах они пропускаются):
 * у каждого устройства свои адрес, скорость и сеть, иначе связь с ними оборвётся.
 */
export function BatchTemplateDialog({ open, onOpenChange, deviceId, selection }: BatchTemplateDialogProps) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const profile = useDeviceProfile(deviceId)
    const project = useProjectStore((s) => s.project)
    const devices = project?.devices ?? NO_DEVICES
    // Подписка на значения и правки: предпросмотр пересчитывается после чтения или записи
    const values = useProjectStore((s) => s.values)
    const edits = useProjectStore((s) => s.edits)
    const connections = useProjectStore((s) => s.connections)

    const [templates, setTemplates] = useState<ConfigTemplate[] | null>(null)
    const [templateId, setTemplateId] = useState<string | null>(null)
    const [checked, setChecked] = useState<Set<string>>(new Set())
    const [running, setRunning] = useState(false)
    const [current, setCurrent] = useState<string | null>(null)
    const [report, setReport] = useState<Record<string, Outcome>>({})
    const stop = useRef(false)

    const code = profile?.code
    const candidates = useMemo(
        () => devices.filter((d) => d.profileRef && parseProfileKey(d.profileRef)?.code === code),
        [devices, code]
    )

    // Список и отметки — в момент открытия
    const wasOpen = useRef(false)
    useEffect(() => {
        if (open && !wasOpen.current && code) {
            const chosen = new Set([deviceId, ...selection])
            setChecked(new Set(candidates.filter((d) => chosen.has(d.id)).map((d) => d.id)))
            setReport({})
            setTemplates(null)
            catalogApi
                .templates(code)
                .then(({ templates }) => {
                    setTemplates(templates)
                    setTemplateId(templates[0]?.id ?? null)
                })
                .catch(showError)
        }
        wasOpen.current = open
    }, [open, code, deviceId, selection, candidates, showError])

    const template = templates?.find((x) => x.id === templateId) ?? null

    const preview = useMemo(() => {
        const s = useProjectStore.getState()
        const out = new Map<string, { change: number; skipped: number; version: string | null }>()
        if (!template) return out
        for (const d of candidates) {
            const p = getDeviceProfile(s, d.id)
            if (!p) continue
            const c = countRows(templateRows(template, p, d.id, d))
            out.set(d.id, {
                change: c.change,
                skipped: c.missing + c.invalid + c.connection,
                version: p.version !== template.profileVersion ? p.version : null,
            })
        }
        return out
        // values и edits — чтобы пересчитать после чтения и записи
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [template, candidates, values, edits])

    if (!profile || !project) return null

    const addressOf = (d: ProjectDevice) => {
        const env = project.environments.find((e) => e.id === getLines(project).get(d.id))
        return env && d.address ? formatDeviceAddress(d.address, env) : ''
    }
    const chosen = candidates.filter((d) => checked.has(d.id))
    const done = Object.keys(report).length > 0 && !running

    async function run() {
        if (!template) return
        const s = useProjectStore.getState()
        const runningDrives = chosen.filter((d) => s.devices[d.id]?.run === 'running').length
        const ok = await confirmAction({
            title: t('batch.confirmTitle'),
            description: [
                t('batch.confirmText', { count: chosen.length, template: template.name }),
                ...(runningDrives > 0 ? [t('batch.confirmRunning', { count: runningDrives })] : []),
            ].join('\n\n'),
            confirmText: t('batch.write', { count: chosen.length }),
            destructive: runningDrives > 0,
        })
        if (!ok) return

        stop.current = false
        setRunning(true)
        setReport({})
        for (const d of chosen) {
            let outcome: Outcome
            const state = useProjectStore.getState()
            const p = getDeviceProfile(state, d.id)
            if (stop.current) outcome = { status: 'skipped', written: 0, failed: 0, message: t('batch.stopped') }
            else if (!isDeviceConnected(state, d.id)) outcome = { status: 'skipped', written: 0, failed: 0, message: t('batch.noConnection') }
            else if (!p) outcome = { status: 'skipped', written: 0, failed: 0, message: t('batch.noProfile') }
            else {
                setCurrent(d.id)
                // Пишутся все допустимые значения шаблона: «совпадает» могло быть посчитано по значению по умолчанию
                const rows = templateRows(template, p, d.id, d).filter((r) => r.status === 'change' || r.status === 'same')
                const writeValues: Record<string, ParameterValue> = Object.fromEntries(rows.map((r) => [r.key, r.value]))
                outcome = await writeDevice(d.id, writeValues)
            }
            setReport((prev) => ({ ...prev, [d.id]: outcome }))
        }
        setCurrent(null)
        setRunning(false)
    }

    async function writeDevice(id: string, writeValues: Record<string, ParameterValue>): Promise<Outcome> {
        if (Object.keys(writeValues).length === 0) return { status: 'ok', written: 0, failed: 0 }
        try {
            const { results } = await runtimeApi.write(id, writeValues)
            const store = useProjectStore.getState()
            const written: string[] = []
            const errors: string[] = []
            let mismatched = 0
            for (const [key, r] of Object.entries(results)) {
                if (!r.ok) {
                    if (r.error) errors.push(`${key}: ${describeError(r.error, t)}`)
                    continue
                }
                written.push(key)
                const parameter = getDeviceParameter(store, id, key)
                if (parameter && r.value !== undefined && !valuesEqual(parameter, r.value, writeValues[key])) mismatched++
            }
            if (written.length > 0) store.clearEdits(id, written)
            const failed = errors.length + mismatched
            return {
                status: failed === 0 ? 'ok' : written.length > 0 ? 'partial' : 'failed',
                written: written.length,
                failed,
                message: errors[0] ?? (mismatched > 0 ? t('batch.mismatch', { count: mismatched }) : undefined),
            }
        } catch (e) {
            return { status: 'failed', written: 0, failed: Object.keys(writeValues).length, message: describeError(e, t) }
        }
    }

    function toggle(id: string) {
        setChecked((prev) => {
            const next = new Set(prev)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    }

    const totals = Object.values(report).reduce(
        (acc, o) => ({ ok: acc.ok + (o.status === 'ok' ? 1 : 0), problems: acc.problems + (o.status === 'ok' ? 0 : 1) }),
        { ok: 0, problems: 0 }
    )

    return (
        <Dialog open={open} onOpenChange={(v) => !running && onOpenChange(v)}>
            <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-3xl">
                <DialogHeader>
                    <DialogTitle>{t('batch.title')}</DialogTitle>
                    <DialogDescription>{t('batch.text')}</DialogDescription>
                </DialogHeader>

                {templates === null ? (
                    <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {t('app.loading')}
                    </div>
                ) : templates.length === 0 ? (
                    <p className="py-4 text-sm text-muted-foreground">
                        {t('template.noneForModel', { model: `${profile.vendor} ${profile.model}` })}
                    </p>
                ) : (
                    <div className="flex min-h-0 flex-col gap-3">
                        <FormField label={t('template.choose')}>
                            <Select value={templateId ?? ''} onValueChange={setTemplateId} disabled={running}>
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {templates.map((x) => (
                                        <SelectItem key={x.id} value={x.id}>
                                            <span className="flex min-w-0 items-center gap-2">
                                                <span className="truncate">{x.name}</span>
                                                <span className="shrink-0 text-xs text-muted-foreground">
                                                    v{x.profileVersion} · {t('template.paramCount', { count: Object.keys(x.values).length })}
                                                </span>
                                            </span>
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </FormField>

                        <p className="text-xs text-muted-foreground">{t('batch.connectionNote')}</p>

                        <div className="min-h-0 overflow-auto rounded-md border">
                            <table className="w-full text-sm">
                                <thead className="sticky top-0 bg-muted/90 text-left text-[11px] uppercase tracking-wide text-muted-foreground backdrop-blur">
                                    <tr>
                                        <th className="w-8 px-3 py-1.5">
                                            <input
                                                type="checkbox"
                                                aria-label={t('batch.all')}
                                                disabled={running}
                                                checked={candidates.length > 0 && checked.size === candidates.length}
                                                onChange={(e) => setChecked(new Set(e.target.checked ? candidates.map((d) => d.id) : []))}
                                            />
                                        </th>
                                        <th className="px-3 py-1.5 font-medium">{t('batch.col.device')}</th>
                                        <th className="px-3 py-1.5 font-medium">{t('batch.col.changes')}</th>
                                        <th className="px-3 py-1.5 font-medium">{t('batch.col.result')}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {candidates.map((d) => {
                                        const info = preview.get(d.id)
                                        const outcome = report[d.id]
                                        const online = connections && isDeviceConnected(useProjectStore.getState(), d.id)
                                        return (
                                            <tr key={d.id} className="border-t border-border/40 align-top">
                                                <td className="px-3 py-1.5">
                                                    <input
                                                        type="checkbox"
                                                        aria-label={d.name}
                                                        disabled={running}
                                                        checked={checked.has(d.id)}
                                                        onChange={() => toggle(d.id)}
                                                    />
                                                </td>
                                                <td className="px-3 py-1.5">
                                                    <div className="flex min-w-0 items-center gap-2">
                                                        <span
                                                            className={cn('h-2 w-2 shrink-0 rounded-full', online ? 'bg-status-online' : 'bg-muted-foreground/40')}
                                                            title={online ? undefined : t('batch.noConnection')}
                                                        />
                                                        <span className="truncate">{d.name}</span>
                                                        <span className="shrink-0 font-mono text-xs text-muted-foreground">{addressOf(d)}</span>
                                                    </div>
                                                    {info?.version && (
                                                        <div className="flex items-center gap-1 text-xs text-status-warning">
                                                            <AlertTriangle className="h-3 w-3" />
                                                            {t('batch.version', { version: info.version, template: template?.profileVersion ?? '' })}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-3 py-1.5 text-xs text-muted-foreground">
                                                    {info ? t('batch.changes', { change: info.change, skipped: info.skipped }) : '—'}
                                                </td>
                                                <td className="px-3 py-1.5 text-xs">
                                                    {current === d.id ? (
                                                        <span className="flex items-center gap-1 text-muted-foreground">
                                                            <Loader2 className="h-3 w-3 animate-spin" />
                                                            {t('batch.writing')}
                                                        </span>
                                                    ) : outcome ? (
                                                        <OutcomeView outcome={outcome} />
                                                    ) : null}
                                                </td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>

                        {done && (
                            <p className={cn('text-sm', totals.problems > 0 ? 'text-status-warning' : 'text-status-online')}>
                                {t('batch.summary', { ok: totals.ok, total: Object.keys(report).length })}
                            </p>
                        )}
                    </div>
                )}

                <DialogFooter className="gap-2 sm:gap-0">
                    {running ? (
                        <Button variant="outline" onClick={() => (stop.current = true)}>
                            {t('batch.stop')}
                        </Button>
                    ) : (
                        <Button variant="outline" onClick={() => onOpenChange(false)}>
                            {done ? t('common.close') : t('common.cancel')}
                        </Button>
                    )}
                    <Button onClick={() => void run()} disabled={running || !template || chosen.length === 0}>
                        {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" />}
                        {t('batch.write', { count: chosen.length })}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

function OutcomeView({ outcome }: { outcome: Outcome }) {
    const { t } = useTranslation()
    const Icon = outcome.status === 'ok' ? CheckCircle2 : outcome.status === 'skipped' ? MinusCircle : outcome.status === 'partial' ? AlertTriangle : XCircle
    const tone =
        outcome.status === 'ok'
            ? 'text-status-online'
            : outcome.status === 'skipped'
              ? 'text-muted-foreground'
              : outcome.status === 'partial'
                ? 'text-status-warning'
                : 'text-destructive'
    return (
        <div className={tone}>
            <span className="flex items-center gap-1">
                <Icon className="h-3 w-3 shrink-0" />
                {outcome.status === 'skipped'
                    ? t('batch.skipped')
                    : t('batch.result', { written: outcome.written, failed: outcome.failed })}
            </span>
            {outcome.message && <div className="mt-0.5 break-words text-muted-foreground">{outcome.message}</div>}
        </div>
    )
}
