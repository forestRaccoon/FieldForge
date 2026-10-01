'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import {
    ADDRESS_FIELDS,
    PROTOCOL_INFO,
    getDeviceAddressKeys,
    ipv4ToNumber,
    parseDeviceAddress,
    type AddressFieldSpec,
    type ProjectDevice,
} from '@core/models'
import type { CatalogEntry } from '@core/profiles/ProfileRegistry'
import { api, runtimeApi } from '@lib/api'
import { useEnvironment, useProjectStore } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation, type Translate, type TranslationKey } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { FormField } from '@components/setup/FormField'

const NO_PROFILE = '__none__'

const FIELD_LABEL: Record<string, TranslationKey> = {
    slaveId: 'address.field.slaveId',
    unitId: 'address.field.unitId',
    host: 'address.field.host',
    port: 'address.field.port',
    nodeId: 'address.field.nodeId',
    deviceInstance: 'address.field.deviceInstance',
    mac: 'address.field.mac',
}

/** Поля, для которых предлагается первый свободный номер. */
const SEQUENTIAL = new Set(['slaveId', 'nodeId', 'mac'])

function fieldOf(d: ProjectDevice, name: string): unknown {
    return (d.address as unknown as Record<string, unknown>)[name]
}

function nextFree(field: AddressFieldSpec, devices: ProjectDevice[], taken: number[] = []): number {
    const used = new Set<number>(taken)
    for (const d of devices) {
        const v = fieldOf(d, field.name)
        if (typeof v === 'number') used.add(v)
    }
    const min = field.min ?? 0
    for (let n = min; n <= (field.max ?? min); n++) if (!used.has(n)) return n
    return min
}

function initialValues(fields: AddressFieldSpec[], devices: ProjectDevice[]): Record<string, string> {
    const out: Record<string, string> = {}
    for (const f of fields) {
        if (SEQUENTIAL.has(f.name)) out[f.name] = String(nextFree(f, devices))
        else if (f.name === 'unitId') out[f.name] = '1'
        else out[f.name] = ''
    }
    return out
}

function buildAddress(
    fields: AddressFieldSpec[],
    values: Record<string, string>,
    t: Translate
): { address: Record<string, unknown>; errors: Record<string, string> } {
    const address: Record<string, unknown> = {}
    const errors: Record<string, string> = {}
    for (const f of fields) {
        const raw = (values[f.name] ?? '').trim()
        if (!raw) {
            if (!f.optional) errors[f.name] = t('setup.error.required')
            continue
        }
        if (f.type === 'ipv4') {
            if (ipv4ToNumber(raw) === null) errors[f.name] = t('setup.error.ipv4')
            else address[f.name] = raw
            continue
        }
        const n = Number(raw)
        if (!Number.isInteger(n)) errors[f.name] = t('setup.error.integer')
        else if (f.min !== undefined && n < f.min) errors[f.name] = t('setup.error.min', { min: f.min })
        else if (f.max !== undefined && n > f.max) errors[f.name] = t('setup.error.max', { max: f.max })
        else address[f.name] = n
    }
    return { address, errors }
}

interface AddDeviceDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
}

export function AddDeviceDialog({ open, onOpenChange }: AddDeviceDialogProps) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const env = useEnvironment()
    const devices = useProjectStore((s) => s.project?.devices ?? NO_DEVICES)

    const [catalog, setCatalog] = useState<CatalogEntry[]>([])
    const [values, setValues] = useState<Record<string, string>>({})
    const [name, setName] = useState('')
    const [profileRef, setProfileRef] = useState(NO_PROFILE)
    const [submitted, setSubmitted] = useState(false)
    const [busy, setBusy] = useState(false)

    const fields = env ? ADDRESS_FIELDS[env.kind] : NO_FIELDS

    // Форма заполняется при открытии: первый свободный адрес, каталог профилей
    const wasOpen = useRef(false)
    useEffect(() => {
        if (open && !wasOpen.current && env) {
            setValues(initialValues(ADDRESS_FIELDS[env.kind], useProjectStore.getState().project?.devices ?? []))
            setName('')
            setProfileRef(NO_PROFILE)
            setSubmitted(false)
            api.get<{ entries: CatalogEntry[] }>('/api/profiles')
                .then((data) => setCatalog(data.entries))
                .catch(() => setCatalog([]))
        }
        wasOpen.current = open
    }, [open, env])

    /** Только версии профилей, поддерживающие протокол окружения. */
    const profileOptions = useMemo(() => {
        if (!env) return []
        return catalog.flatMap((entry) =>
            entry.versions
                .filter((v) => v.protocols.includes(env.kind))
                .map((v) => ({ key: v.key, label: `${entry.vendor} ${entry.model} · v${v.version}` }))
        )
    }, [catalog, env])

    const { address, errors } = useMemo(() => buildAddress(fields, values, t), [fields, values, t])
    const parsed = env && Object.keys(errors).length === 0 ? parseDeviceAddress(env.kind, address) : null

    const owner = useMemo(() => {
        if (!env || !parsed) return null
        const keys = new Set(getDeviceAddressKeys(parsed, env))
        return devices.find((d) => getDeviceAddressKeys(d.address, env).some((k) => keys.has(k))) ?? null
    }, [devices, env, parsed])

    if (!env) return null
    const protocol = PROTOCOL_INFO[env.kind].label

    async function submit(more: boolean) {
        setSubmitted(true)
        if (!env || !parsed || owner) return

        setBusy(true)
        try {
            const request: AddDeviceRequest = {
                address: parsed,
                profileRef: profileRef === NO_PROFILE ? null : profileRef,
                method: 'manual',
                ...(name.trim() ? { name: name.trim() } : {}),
            }
            const { deviceIds } = await runtimeApi.addDevices([request])
            if (deviceIds[0]) useProjectStore.getState().selectDevice(deviceIds[0])
            toast.success(t('addDevice.added'))

            if (more) {
                // Следующий свободный номер с учётом только что добавленного устройства
                setValues((v) => {
                    const next = { ...v }
                    for (const f of fields) {
                        if (SEQUENTIAL.has(f.name)) next[f.name] = String(nextFree(f, devices, [Number(v[f.name])]))
                    }
                    return next
                })
                setName('')
                setSubmitted(false)
            } else {
                onOpenChange(false)
            }
        } catch (e) {
            showError(e)
        } finally {
            setBusy(false)
        }
    }

    return (
        <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{t('addDevice.title')}</DialogTitle>
                    <DialogDescription>{t('addDevice.text', { protocol })}</DialogDescription>
                </DialogHeader>

                <form
                    id="add-device-form"
                    className="space-y-4"
                    onSubmit={(e) => {
                        e.preventDefault()
                        void submit(false)
                    }}
                >
                    <div className="grid grid-cols-2 gap-3">
                        {fields.map((f) => {
                            const error = submitted ? errors[f.name] : undefined
                            return (
                                <FormField
                                    key={f.name}
                                    label={FIELD_LABEL[f.name] ? t(FIELD_LABEL[f.name]) : f.name}
                                    htmlFor={`addr-${f.name}`}
                                    error={error}
                                    hint={f.type === 'int' && f.min !== undefined && f.max !== undefined ? `${f.min}…${f.max}` : undefined}
                                    className={cn(f.type === 'ipv4' && 'col-span-2')}
                                >
                                    <Input
                                        id={`addr-${f.name}`}
                                        inputMode={f.type === 'int' ? 'numeric' : 'decimal'}
                                        value={values[f.name] ?? ''}
                                        placeholder={f.type === 'ipv4' ? '192.168.1.10' : undefined}
                                        onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                                        className={cn('font-mono', error && 'border-destructive')}
                                    />
                                </FormField>
                            )
                        })}
                    </div>

                    {owner && <p className="text-xs text-destructive">{t('addDevice.duplicate', { name: owner.name })}</p>}

                    <FormField label={t('addDevice.name')} htmlFor="add-device-name">
                        <Input
                            id="add-device-name"
                            value={name}
                            maxLength={100}
                            placeholder={t('addDevice.namePlaceholder')}
                            onChange={(e) => setName(e.target.value)}
                        />
                    </FormField>

                    <FormField label={t('addDevice.profile')} hint={t('addDevice.profileHint', { protocol })}>
                        <Select value={profileRef} onValueChange={setProfileRef}>
                            <SelectTrigger>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value={NO_PROFILE}>{t('addDevice.profileNone')}</SelectItem>
                                {profileOptions.map((o) => (
                                    <SelectItem key={o.key} value={o.key}>
                                        {o.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </FormField>
                </form>

                <DialogFooter className="gap-2 sm:gap-0">
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                        {t('common.cancel')}
                    </Button>
                    <Button variant="secondary" onClick={() => void submit(true)} disabled={busy}>
                        {t('addDevice.addMore')}
                    </Button>
                    <Button type="submit" form="add-device-form" disabled={busy}>
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        {t('addDevice.add')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

/** Стабильные пустые значения для селекторов стора (иначе — лишние перерисовки). */
const NO_DEVICES: ProjectDevice[] = []
const NO_FIELDS: AddressFieldSpec[] = []

type AddDeviceRequest = import('@core/runtime/types').AddDeviceRequest