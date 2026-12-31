'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { formatDeviceAddress, getParameterDefault, isConnectionParameter, isWritable, type ProfileParameter, type ProjectDevice } from '@core/models'
import { valuesEqual } from '@core/values'
import { getLines, useDevice, useDeviceProfile, useProjectStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { FormField } from '@components/setup/FormField'
import { effectiveValue } from './device-values'
import { ValuesDiffTable, type DiffRow } from './ValuesDiffTable'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'

interface CopyValuesDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    deviceId: string
}

function copyableParameters(profileParameters: ProfileParameter[]): ProfileParameter[] {
    // Параметры связи у каждого устройства свои, команды (сброс, автонастройка) — не настройка: их не копируем
    return profileParameters.filter((p) => isWritable(p) && !isConnectionParameter(p) && !p.action)
}

// Непрочитанное значение — значение по умолчанию профиля (в проекте хранятся только отличия)
const valueOf = (d: ProjectDevice, p: ProfileParameter) => effectiveValue(d.id, d, p.key) ?? getParameterDefault(p)

export function CopyValuesDialog({ open, onOpenChange, deviceId }: CopyValuesDialogProps) {
    const { t } = useTranslation()
    const device = useDevice(deviceId)
    const profile = useDeviceProfile(deviceId)
    const project = useProjectStore((s) => s.project)
    const devices = project?.devices ?? NO_DEVICES

    const [sourceId, setSourceId] = useState<string | null>(null)
    /** Различия, которые не переносить (сняты отметки). */
    const [skipped, setSkipped] = useState<Set<string>>(new Set())
    useEffect(() => setSkipped(new Set()), [sourceId])

    const parameters = useMemo(
        () => (profile ? copyableParameters(profile.configuration.parameters) : []),
        [profile]
    )

    /** Устройства с тем же профилем — единственные, у которых совпадают ключи параметров. */
    const sources = useMemo(() => {
        if (!device?.profileRef) return []
        return devices.filter((d) => d.id !== device.id && d.profileRef === device.profileRef)
    }, [devices, device?.id, device?.profileRef])

    // Выбор — в момент открытия, чтобы перерисовки страницы его не сбивали
    const wasOpen = useRef(false)
    useEffect(() => {
        if (open && !wasOpen.current) setSourceId(sources[0]?.id ?? null)
        wasOpen.current = open
    }, [open, sources])

    const rows = useMemo<DiffRow[]>(() => {
        const source = sources.find((s) => s.id === sourceId)
        if (!source || !device) return []
        const out: DiffRow[] = []
        for (const p of parameters) {
            const value = valueOf(source, p)
            const current = valueOf(device, p)
            if (value === undefined || (current !== undefined && valuesEqual(p, value, current))) continue
            out.push({ key: p.key, parameter: p, value, current, status: 'change' })
        }
        return out
    }, [sources, sourceId, device, parameters])

    if (!device || !project) return null
    const addressOf = (d: ProjectDevice) => {
        const env = project.environments.find((e) => e.id === getLines(project).get(d.id))
        return env && d.address ? formatDeviceAddress(d.address, env) : ''
    }

    const taken = rows.filter((r) => !skipped.has(r.key))

    function apply() {
        const store = useProjectStore.getState()
        for (const r of taken) store.commitEdit(deviceId, r.parameter!, r.value)
        toast.success(t('copy.done', { count: taken.length }))
        onOpenChange(false)
    }

    const toggle = (key: string) =>
        setSkipped((prev) => {
            const next = new Set(prev)
            if (!next.delete(key)) next.add(key)
            return next
        })

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-3xl">
                <DialogHeader>
                    <DialogTitle>{t('copy.title')}</DialogTitle>
                    <DialogDescription>{t('copy.text')}</DialogDescription>
                </DialogHeader>

                <div className="flex min-h-0 flex-col gap-4">
                    <FormField label={t('copy.profile')}>
                        <div className="rounded-md bg-muted/50 px-3 py-1.5 text-sm">
                            {profile ? `${profile.vendor} ${profile.model} · v${profile.version}` : t('device.profileNotAssigned')}
                        </div>
                    </FormField>

                    {sources.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{t('copy.noSources')}</p>
                    ) : (
                        <FormField label={t('copy.source')} hint={t('copy.hint')}>
                            <Select value={sourceId ?? ''} onValueChange={setSourceId}>
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {sources.map((s) => (
                                        <SelectItem key={s.id} value={s.id}>
                                            <span className="flex min-w-0 items-center gap-2">
                                                <span className="min-w-0 truncate">{s.name}</span>
                                                <span className="shrink-0 font-mono text-xs text-muted-foreground">{addressOf(s)}</span>
                                            </span>
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </FormField>
                    )}

                    {sourceId &&
                        (rows.length === 0 ? (
                            <p className="text-sm text-muted-foreground">{t('copy.nothing')}</p>
                        ) : (
                            <>
                                <p className="text-xs text-muted-foreground">{t('copy.summary', { count: rows.length })}</p>
                                <ValuesDiffTable rows={rows} valueLabel={t('copy.col.source')} skipped={skipped} onToggle={toggle} />
                            </>
                        ))}
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        {t('common.cancel')}
                    </Button>
                    <Button onClick={apply} disabled={taken.length === 0}>
                        <Copy className="h-4 w-4" />
                        {t('copy.apply', { count: taken.length })}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

const NO_DEVICES: ProjectDevice[] = []