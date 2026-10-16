'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Copy, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { formatDeviceAddress, isWritable, type ParameterValue, type ProfileParameter, type ProjectDevice } from '@core/models'
import { getLines, useDevice, useDeviceProfile, useProjectStore } from '@lib/stores'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { FormField } from '@components/setup/FormField'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'

interface CopyValuesDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    deviceId: string
}

/** Текущее значение устройства так, как его видит пользователь: правка → прочитанное → сохранённое. */
function effectiveValue(deviceId: string, device: ProjectDevice, key: string): ParameterValue | undefined {
    const s = useProjectStore.getState()
    const edit = s.edits[deviceId]?.[key]
    if (edit !== undefined) return edit
    const live = s.values[deviceId]?.[key]?.value
    if (live !== undefined) return live
    return device.values[key]
}

function copyableParameters(profileParameters: ProfileParameter[]): ProfileParameter[] {
    return profileParameters.filter(isWritable)
}

export function CopyValuesDialog({ open, onOpenChange, deviceId }: CopyValuesDialogProps) {
    const { t } = useTranslation()
    const device = useDevice(deviceId)
    const profile = useDeviceProfile(deviceId)
    const project = useProjectStore((s) => s.project)
    const devices = project?.devices ?? NO_DEVICES

    const [sourceId, setSourceId] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)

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

    const availability = useMemo(() => {
        const map = new Map<string, number>()
        for (const s of sources) {
            let have = 0
            for (const p of parameters) if (effectiveValue(s.id, s, p.key) !== undefined) have++
            map.set(s.id, have)
        }
        return map
    }, [sources, parameters])

    if (!device || !project) return null
    const addressOf = (d: ProjectDevice) => {
        const env = project.environments.find((e) => e.id === getLines(project).get(d.id))
        return env && d.address ? formatDeviceAddress(d.address, env) : ''
    }

    async function apply() {
        const source = sources.find((s) => s.id === sourceId)
        if (!source) return

        setBusy(true)
        try {
            const store = useProjectStore.getState()
            const before = new Set(Object.keys(store.edits[deviceId] ?? {}))
            let missing = 0
            const touched: string[] = []

            for (const p of parameters) {
                const value = effectiveValue(source.id, source, p.key)
                if (value === undefined) {
                    missing++
                    continue
                }
                store.commitEdit(deviceId, p, value)
                touched.push(p.key)
            }

            const after = useProjectStore.getState().edits[deviceId] ?? {}
            const transferred = touched.filter((k) => k in after && !before.has(k)).length
            const same = touched.length - transferred

            if (transferred === 0 && same === 0) {
                toast.info(t('copy.nothing'))
            } else {
                toast.success(t('copy.done', { transferred }), {
                    description: t('copy.result', { transferred, same, missing }),
                })
            }
            onOpenChange(false)
        } finally {
            setBusy(false)
        }
    }

    return (
        <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{t('copy.title')}</DialogTitle>
                    <DialogDescription>{t('copy.text')}</DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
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
                                    {sources.map((s) => {
                                        const have = availability.get(s.id) ?? 0
                                        return (
                                            <SelectItem key={s.id} value={s.id}>
                                                <span className="flex min-w-0 items-center gap-2">
                                                    <span className="min-w-0 truncate">{s.name}</span>
                                                    <span className="shrink-0 font-mono text-xs text-muted-foreground">
                                                        {addressOf(s)}
                                                    </span>
                                                    <span
                                                        className={cn(
                                                            'shrink-0 text-xs',
                                                            have === 0 ? 'text-status-warning' : 'text-muted-foreground'
                                                        )}
                                                    >
                                                        {t('copy.values', { have, total: parameters.length })}
                                                    </span>
                                                </span>
                                            </SelectItem>
                                        )
                                    })}
                                </SelectContent>
                            </Select>
                        </FormField>
                    )}
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                        {t('common.cancel')}
                    </Button>
                    <Button onClick={() => void apply()} disabled={busy || !sourceId}>
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" />}
                        {t('copy.apply')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

const NO_DEVICES: ProjectDevice[] = []