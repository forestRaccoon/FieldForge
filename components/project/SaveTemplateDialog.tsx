'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Loader2, Save } from 'lucide-react'
import type { Profile } from '@core/models'
import { formatValue, localize, validateValue } from '@core/values'
import { toast } from 'sonner'
import { catalogApi } from '@lib/api'
import { confirmAction, useDevice, useDeviceProfile } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { FormField } from '@components/setup/FormField'
import { isTemplateNameTaken, templateValues } from './device-values'

interface SaveTemplateDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    deviceId: string
}

/** Настройка устройства (configuration, отличия от значений по умолчанию) — в библиотеку шаблонов модели. */
export function SaveTemplateDialog({ open, onOpenChange, deviceId }: SaveTemplateDialogProps) {
    const { t, locale } = useTranslation()
    const showError = useErrorToast()
    const device = useDevice(deviceId)
    const profile = useDeviceProfile(deviceId)
    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [busy, setBusy] = useState(false)

    // Значения и имя по умолчанию — в момент открытия, чтобы опрос не менял их под рукой
    const wasOpen = useRef(false)
    const [values, setValues] = useState<Record<string, number | string>>({})
    const [rejected, setRejected] = useState<Array<[string, number | string]>>([])
    useEffect(() => {
        if (open && !wasOpen.current && device && profile) {
            setName(device.name)
            setDescription('')
            const { valid, invalid } = splitValid(profile, templateValues(device, profile))
            setValues(valid)
            setRejected(invalid)
        }
        wasOpen.current = open
    }, [open, device, profile])
    const count = useMemo(() => Object.keys(values).length, [values])

    if (!device || !profile) return null

    async function save(overwrite = false) {
        if (!profile) return
        setBusy(true)
        try {
            const input = { name: name.trim(), description: description.trim(), profileVersion: profile.version, values, overwrite }
            await catalogApi.saveTemplate(profile.code, input)
            toast.success(t('template.saved', { name: input.name }))
            onOpenChange(false)
        } catch (e) {
            if (!overwrite && isTemplateNameTaken(e)) {
                const ok = await confirmAction({
                    title: t('template.overwriteTitle'),
                    description: t('template.overwriteText', { name: name.trim() }),
                    confirmText: t('template.overwrite'),
                    destructive: true,
                })
                if (ok) return void (await save(true))
            } else {
                showError(e)
            }
        } finally {
            setBusy(false)
        }
    }

    return (
        <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{t('template.saveTitle')}</DialogTitle>
                    <DialogDescription>{t('template.saveText')}</DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                    <FormField label={t('template.profile')}>
                        <div className="rounded-md bg-muted/50 px-3 py-1.5 text-sm">
                            {profile.vendor} {profile.model} · v{profile.version}
                        </div>
                    </FormField>
                    <FormField label={t('template.name')} htmlFor="template-name">
                        <Input id="template-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
                    </FormField>
                    <FormField label={t('template.description')} htmlFor="template-description">
                        <Input
                            id="template-description"
                            value={description}
                            maxLength={1000}
                            onChange={(e) => setDescription(e.target.value)}
                        />
                    </FormField>
                    <p className={count === 0 ? 'text-sm text-status-warning' : 'text-sm text-muted-foreground'}>
                        {count === 0 ? t('template.nothingToSave') : t('template.willSave', { count })}
                    </p>
                    {rejected.length > 0 && (
                        <div className="rounded-md border border-status-warning/40 bg-status-warning/10 px-3 py-2 text-xs text-status-warning">
                            <div className="flex items-center gap-1.5 font-medium">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                {t('template.rejected', { count: rejected.length })}
                            </div>
                            <ul className="mt-1 max-h-32 space-y-0.5 overflow-auto text-foreground/80">
                                {rejected.map(([key, value]) => {
                                    const p = profile.configuration.parameters.find((x) => x.key === key)
                                    return (
                                        <li key={key}>
                                            {p ? localize(p.name, locale) : key}: <span className="font-mono">{p ? formatValue(p, value, locale).text : String(value)}</span>
                                        </li>
                                    )
                                })}
                            </ul>
                        </div>
                    )}
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                        {t('common.cancel')}
                    </Button>
                    <Button onClick={() => void save()} disabled={busy || count === 0 || !name.trim()}>
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                        {t('template.save')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

/** Значения вне описания профиля (диапазон, разряды) сервер не примет — их показываем и в шаблон не включаем. */
function splitValid(profile: Profile, values: Record<string, number | string>) {
    const valid: Record<string, number | string> = {}
    const invalid: Array<[string, number | string]> = []
    for (const [key, value] of Object.entries(values)) {
        const p = profile.configuration.parameters.find((x) => x.key === key)
        if (p && validateValue(p, value)) invalid.push([key, value])
        else valid[key] = value
    }
    return { valid, invalid }
}
