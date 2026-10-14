'use client'

import { useEffect, useMemo, useState } from 'react'
import { Cable, Loader2 } from 'lucide-react'
import {
    ADDRESS_FIELDS,
    PROTOCOL_COLORS,
    PROTOCOL_INFO,
    describeLink,
    getDeviceAddressKeys,
    parseDeviceAddress,
    type AddressFieldSpec,
    type DeviceAddress,
    type ProjectDevice,
    type ProjectEnvironment,
    type Protocol,
} from '@core/models'
import { runtimeApi } from '@lib/api'
import { getLines, useProjectStore } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { FormField } from '@components/setup/FormField'
import { addressFieldLabel, addressToValues, valuesToAddress } from '@components/setup/address-form'

export interface AttachRequest {
    wire: { kind: Protocol; a: string; b: string }
    env: ProjectEnvironment
    /** Устройства, которые этим проводом попадают на линию и которым нужен адрес. */
    devices: ProjectDevice[]
}

const NO_FIELDS: AddressFieldSpec[] = []

/** Поля, для которых предлагается первый свободный номер. */
const SEQUENTIAL = new Set(['slaveId', 'nodeId', 'mac'])

function suggest(fields: AddressFieldSpec[], used: Map<string, Set<number>>): Record<string, string> {
    const out: Record<string, string> = {}
    for (const f of fields) {
        if (SEQUENTIAL.has(f.name)) {
            const taken = used.get(f.name) ?? new Set<number>()
            let n = f.min ?? 0
            while (taken.has(n) && n < (f.max ?? n)) n++
            taken.add(n)
            used.set(f.name, taken)
            out[f.name] = String(n)
        } else {
            out[f.name] = f.name === 'unitId' ? '1' : ''
        }
    }
    return out
}

/** Подключение проводом: адреса устройств на новой для них линии (свободные номера подставлены). */
export function AttachDialog({ request, onClose }: { request: AttachRequest | null; onClose: () => void }) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const project = useProjectStore((s) => s.project)
    const [values, setValues] = useState<Record<string, Record<string, string>>>({})
    const [submitted, setSubmitted] = useState(false)
    const [busy, setBusy] = useState(false)

    const fields = request ? ADDRESS_FIELDS[request.env.kind] : NO_FIELDS

    /** Устройства, уже стоящие на этой линии, — их адреса заняты. */
    const lineDevices = useMemo(() => {
        if (!request || !project) return []
        const lines = getLines(project)
        return project.devices.filter((d) => lines.get(d.id) === request.env.id)
    }, [request, project])

    useEffect(() => {
        if (!request) return
        const used = new Map<string, Set<number>>()
        for (const d of lineDevices) {
            for (const [k, v] of Object.entries((d.address ?? {}) as Record<string, unknown>)) {
                if (typeof v === 'number') used.set(k, (used.get(k) ?? new Set()).add(v))
            }
        }
        const next: Record<string, Record<string, string>> = {}
        for (const d of request.devices) {
            const own = parseDeviceAddress(request.env.kind, d.address)
            next[d.id] = own ? addressToValues(ADDRESS_FIELDS[request.env.kind], own) : suggest(ADDRESS_FIELDS[request.env.kind], used)
        }
        setValues(next)
        setSubmitted(false)
        // Предложение считается один раз при открытии
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [request])

    const parsed = useMemo(() => {
        if (!request) return { addresses: {}, errors: {} }
        const env = request.env
        const addresses: Record<string, DeviceAddress> = {}
        const errors: Record<string, Record<string, string>> = {}
        const owners = new Map<string, string>()
        for (const d of lineDevices) {
            if (d.address) for (const k of getDeviceAddressKeys(d.address, env)) owners.set(k, d.name)
        }
        for (const d of request.devices) {
            const { address, errors: e } = valuesToAddress(fields, values[d.id] ?? {}, t)
            const parsedAddress = Object.keys(e).length === 0 ? parseDeviceAddress(env.kind, address) : null
            if (!parsedAddress) {
                errors[d.id] = e
                continue
            }
            const keys = getDeviceAddressKeys(parsedAddress, env)
            const owner = keys.map((k) => owners.get(k)).find(Boolean)
            if (owner) {
                errors[d.id] = { _: t('addDevice.duplicate', { name: owner }) }
                continue
            }
            for (const k of keys) owners.set(k, d.name)
            addresses[d.id] = parsedAddress
        }
        return { addresses, errors }
    }, [request, values, fields, lineDevices, t])

    if (!request) return null
    const color = PROTOCOL_COLORS[request.env.kind]

    async function connect() {
        setSubmitted(true)
        if (!request || Object.keys(parsed.errors).length > 0) return
        setBusy(true)
        try {
            const { project } = await runtimeApi.addWire({ ...request.wire, addresses: parsed.addresses })
            useProjectStore.getState().applyProject(project)
            onClose()
        } catch (e) {
            showError(e)
        } finally {
            setBusy(false)
        }
    }

    return (
        <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
            <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Cable className="h-5 w-5" style={{ color }} />
                        {t('canvas.attach.title', { protocol: PROTOCOL_INFO[request.env.kind].label })}
                    </DialogTitle>
                    <DialogDescription>{t('canvas.attach.text', { link: describeLink(request.env.link) })}</DialogDescription>
                </DialogHeader>

                <form
                    id="attach-form"
                    className="-mx-6 flex-1 space-y-3 overflow-y-auto px-6 py-1"
                    onSubmit={(e) => {
                        e.preventDefault()
                        void connect()
                    }}
                >
                    {request.devices.map((d) => {
                        const errs = submitted ? parsed.errors[d.id] ?? {} : {}
                        return (
                            <div key={d.id} className="rounded-md border p-3">
                                <div className="mb-2 truncate text-sm font-medium">{d.name}</div>
                                <div className="grid grid-cols-2 gap-2">
                                    {fields.map((f) => (
                                        <FormField
                                            key={f.name}
                                            label={addressFieldLabel(f.name, t)}
                                            error={errs[f.name]}
                                            className={cn(f.type === 'ipv4' && 'col-span-2')}
                                        >
                                            <Input
                                                value={values[d.id]?.[f.name] ?? ''}
                                                inputMode={f.type === 'int' ? 'numeric' : 'decimal'}
                                                placeholder={f.optional ? t('canvas.attach.optional') : undefined}
                                                onChange={(e) =>
                                                    setValues((v) => ({ ...v, [d.id]: { ...v[d.id], [f.name]: e.target.value } }))
                                                }
                                                className={cn('h-8 font-mono', errs[f.name] && 'border-destructive')}
                                            />
                                        </FormField>
                                    ))}
                                </div>
                                {errs._ && <p className="mt-1 text-xs text-destructive">{errs._}</p>}
                            </div>
                        )
                    })}
                </form>

                <DialogFooter>
                    <Button variant="outline" onClick={onClose} disabled={busy}>
                        {t('common.cancel')}
                    </Button>
                    <Button type="submit" form="attach-form" disabled={busy}>
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        {t('canvas.attach.connect')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
