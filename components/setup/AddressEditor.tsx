'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2, RotateCcw } from 'lucide-react'
import {
    ADDRESS_FIELDS,
    getDeviceAddressKeys,
    parseDeviceAddress,
    type DeviceAddress,
    type ProjectDevice,
    type ProjectEnvironment,
} from '@core/models'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { FormField } from './FormField'
import { addressFieldLabel, addressToValues, valuesToAddress } from './address-form'

interface AddressEditorProps {
    device: ProjectDevice
    env: ProjectEnvironment
    devices: ProjectDevice[]
    disabled?: boolean
    onSave: (address: DeviceAddress) => Promise<boolean>
}

/** Редактор адреса устройства: поля строятся по протоколу, занятый адрес подсвечивается сразу. */
export function AddressEditor({ device, env, devices, disabled, onSave }: AddressEditorProps) {
    const { t } = useTranslation()
    const fields = ADDRESS_FIELDS[env.kind]
    const addressJson = JSON.stringify(device.address)
    const [values, setValues] = useState(() => addressToValues(fields, device.address))
    const [busy, setBusy] = useState(false)

    // Адрес сменился снаружи (например, записан новый slaveId) — показываем новый
    useEffect(() => {
        setValues(addressToValues(ADDRESS_FIELDS[env.kind], JSON.parse(addressJson) as DeviceAddress | null))
    }, [addressJson, env.kind])

    const { address, errors } = useMemo(() => valuesToAddress(fields, values, t), [fields, values, t])

    const parsed = useMemo(() => {
        if (Object.keys(errors).length > 0) return null
        // Поля, которых нет в форме (например, route у BACnet/IP), сохраняются
        const merged = { ...(JSON.parse(addressJson) as Record<string, unknown> | null) }
        for (const f of fields) delete merged[f.name]
        Object.assign(merged, address)
        return parseDeviceAddress(env.kind, merged)
    }, [errors, address, addressJson, fields, env.kind])

    const changed = parsed !== null && JSON.stringify(parsed) !== addressJson

    const owner = useMemo(() => {
        if (!parsed || !changed) return null
        const keys = new Set(getDeviceAddressKeys(parsed, env))
        return (
            devices.find(
                (d) => d.id !== device.id && d.address !== null && getDeviceAddressKeys(d.address, env).some((k) => keys.has(k))
            ) ?? null
        )
    }, [parsed, changed, devices, device.id, env])

    const dirty = JSON.stringify(values) !== JSON.stringify(addressToValues(fields, JSON.parse(addressJson) as DeviceAddress | null))

    async function save() {
        if (!parsed || !changed || owner) return
        setBusy(true)
        try {
            await onSave(parsed)
        } finally {
            setBusy(false)
        }
    }

    return (
        <form
            className="space-y-2"
            onSubmit={(e) => {
                e.preventDefault()
                void save()
            }}
        >
            <div className="grid grid-cols-2 gap-2">
                {fields.map((f) => (
                    <FormField
                        key={f.name}
                        label={addressFieldLabel(f.name, t)}
                        htmlFor={`edit-addr-${f.name}`}
                        error={dirty ? errors[f.name] : undefined}
                        className={cn(f.type === 'ipv4' && 'col-span-2')}
                    >
                        <Input
                            id={`edit-addr-${f.name}`}
                            value={values[f.name] ?? ''}
                            disabled={disabled || busy}
                            inputMode={f.type === 'int' ? 'numeric' : 'decimal'}
                            // Необязательное поле пустое — подсказкой показываем, что возьмётся из настроек протокола
                            placeholder={f.optional ? defaultOf(env, f.name) : undefined}
                            onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                            className={cn('h-8 font-mono', dirty && errors[f.name] && 'border-destructive')}
                        />
                    </FormField>
                ))}
            </div>

            {owner && <p className="text-xs text-destructive">{t('addDevice.duplicate', { name: owner.name })}</p>}

            {dirty && (
                <>
                    <p className="text-xs text-muted-foreground">{t('props.addressHint')}</p>
                    <div className="flex gap-2">
                        <Button type="submit" size="sm" disabled={!changed || owner !== null || busy || disabled}>
                            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            {t('common.apply')}
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => setValues(addressToValues(fields, JSON.parse(addressJson) as DeviceAddress | null))}
                        >
                            <RotateCcw className="h-3.5 w-3.5" />
                            {t('common.reset')}
                        </Button>
                    </div>
                </>
            )}
        </form>
    )
}

function defaultOf(env: ProjectEnvironment, field: string): string | undefined {
    const value = (env.protocol as Record<string, unknown>)[field]
    return typeof value === 'number' ? String(value) : undefined
}
