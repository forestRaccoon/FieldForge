'use client'

import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, FileInput, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { getParameterDefault, type ParameterValue, type ProfileParameter } from '@core/models'
import { formatValue, localize, validateValue, valuesEqual } from '@core/values'
import { catalogApi, type ConfigTemplate } from '@lib/api'
import { useDevice, useDeviceProfile, useProjectStore } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { FormField } from '@components/setup/FormField'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { effectiveValue } from './device-values'

interface ApplyTemplateDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    deviceId: string
}

type RowStatus = 'change' | 'same' | 'missing' | 'invalid'

interface Row {
    key: string
    parameter: ProfileParameter | null
    value: ParameterValue
    current: ParameterValue | undefined
    status: RowStatus
}

/**
 * Шаблон модели → правки устройства (жёлтые ячейки). На привод ничего не пишется: запись — только
 * кнопкой «Записать». Шаблон другой версии профиля применяется по совпадающим параметрам.
 */
export function ApplyTemplateDialog({ open, onOpenChange, deviceId }: ApplyTemplateDialogProps) {
    const { t, locale } = useTranslation()
    const showError = useErrorToast()
    const device = useDevice(deviceId)
    const profile = useDeviceProfile(deviceId)
    const [templates, setTemplates] = useState<ConfigTemplate[] | null>(null)
    const [selectedId, setSelectedId] = useState<string | null>(null)

    const code = profile?.code
    useEffect(() => {
        if (!open || !code) return
        setTemplates(null)
        catalogApi
            .templates(code)
            .then(({ templates }) => {
                setTemplates(templates)
                setSelectedId(templates[0]?.id ?? null)
            })
            .catch(showError)
    }, [open, code, showError])

    const template = templates?.find((x) => x.id === selectedId) ?? null

    const rows = useMemo<Row[]>(() => {
        if (!template || !profile || !device) return []
        const byKey = new Map(profile.configuration.parameters.map((p) => [p.key, p]))
        return Object.entries(template.values).map(([key, value]) => {
            const parameter = byKey.get(key) ?? null
            if (!parameter) return { key, parameter, value, current: undefined, status: 'missing' }
            const current = effectiveValue(deviceId, device, key) ?? getParameterDefault(parameter)
            const status: RowStatus = validateValue(parameter, value)
                ? 'invalid'
                : current !== undefined && valuesEqual(parameter, value, current)
                  ? 'same'
                  : 'change'
            return { key, parameter, value, current, status }
        })
    }, [template, profile, device, deviceId])

    const counts = useMemo(() => {
        const c: Record<RowStatus, number> = { change: 0, same: 0, missing: 0, invalid: 0 }
        for (const r of rows) c[r.status]++
        return c
    }, [rows])

    if (!device || !profile) return null

    function apply() {
        const store = useProjectStore.getState()
        for (const r of rows) if (r.status === 'change' && r.parameter) store.commitEdit(deviceId, r.parameter, r.value)
        toast.success(t('template.applied', { count: counts.change }), {
            description: t('template.appliedResult', {
                change: counts.change,
                same: counts.same,
                skipped: counts.missing + counts.invalid,
            }),
        })
        onOpenChange(false)
    }

    const show = (p: ProfileParameter | null, v: ParameterValue | undefined) =>
        p && v !== undefined ? formatValue(p, v, locale).text : v === undefined ? '—' : String(v)

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-3xl">
                <DialogHeader>
                    <DialogTitle>{t('template.applyTitle')}</DialogTitle>
                    <DialogDescription>{t('template.applyText')}</DialogDescription>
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
                            <Select value={selectedId ?? ''} onValueChange={setSelectedId}>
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

                        {template?.description && <p className="text-xs text-muted-foreground">{template.description}</p>}

                        {template && template.profileVersion !== profile.version && (
                            <div className="flex items-start gap-2 rounded-md border border-status-warning/40 bg-status-warning/10 px-3 py-2 text-xs text-status-warning">
                                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                {t('template.versionMismatch', { template: template.profileVersion, device: profile.version })}
                            </div>
                        )}

                        {template && (
                            <>
                                <p className="text-xs text-muted-foreground">
                                    {t('template.summary', {
                                        change: counts.change,
                                        same: counts.same,
                                        skipped: counts.missing + counts.invalid,
                                    })}
                                </p>
                                <div className="min-h-0 overflow-auto rounded-md border">
                                    <table className="w-full text-sm">
                                        <thead className="sticky top-0 bg-muted/90 text-left text-[11px] uppercase tracking-wide text-muted-foreground backdrop-blur">
                                            <tr>
                                                <th className="px-3 py-1.5 font-medium">{t('template.col.parameter')}</th>
                                                <th className="px-3 py-1.5 font-medium">{t('template.col.default')}</th>
                                                <th className="px-3 py-1.5 font-medium">{t('template.col.current')}</th>
                                                <th className="px-3 py-1.5 font-medium">{t('template.col.template')}</th>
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
                                                            (r.status === 'missing' || r.status === 'invalid') && 'text-destructive'
                                                        )}
                                                    >
                                                        <td className="px-3 py-1.5">
                                                            <div className="truncate">
                                                                {r.parameter ? localize(r.parameter.name, locale) : r.key}
                                                            </div>
                                                            {(r.status === 'missing' || r.status === 'invalid') && (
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
                            </>
                        )}
                    </div>
                )}

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        {t('common.cancel')}
                    </Button>
                    <Button onClick={apply} disabled={!template || counts.change === 0}>
                        <FileInput className="h-4 w-4" />
                        {t('template.apply', { count: counts.change })}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
