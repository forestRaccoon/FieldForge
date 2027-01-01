'use client'

import { useEffect, useId, useState } from 'react'
import type { BenchServerLink, BenchSession, IpLinkConfig, SerialLinkConfig } from '@core/models'
import { benchApi, type BenchSessionInput } from '@lib/api'
import { useErrorToast, useSystemResources } from '@lib/hooks'
import { sortInterfaces } from '@lib/utils/interfaces'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Segmented } from '@components/ui/segmented'
import { FormField } from '@components/setup/FormField'
import { LinkFields } from '@components/setup/LinkFields'
import { defaultLink } from '@components/setup/environment-form'

/** Роль в окне; у BACnet/IP свои роли bacnet-client и bacnet-server. */
type Role = 'client' | 'server'
type Kind = BenchSession['link']['kind']
type Listen = Extract<BenchServerLink, { kind: 'modbus-tcp' }>['listen']

interface Draft {
    role: Role
    name: string
    kind: Kind
    serial: SerialLinkConfig
    frameDelay: string
    host: string
    port: string
    listen: Listen
    ip: IpLinkConfig
    timeoutMs: string
    retries: string
    interval: string
    priority: string
    network: string
}

/** Новое подключение: таймаут, повторы и порт по умолчанию — свои у каждого протокола. */
const KIND_DEFAULTS: Record<Kind, Partial<Draft>> = {
    'modbus-rtu': { timeoutMs: '1000', retries: '0' },
    'modbus-tcp': { timeoutMs: '1000', retries: '0', port: '502' },
    'bacnet-ip': { timeoutMs: '3000', retries: '1', port: '47808' },
}

function toDraft(s: BenchSession | null): Draft {
    const link = s?.link
    return {
        role: s?.role === 'server' || s?.role === 'bacnet-server' ? 'server' : 'client',
        name: s?.name ?? '',
        kind: link?.kind ?? 'modbus-rtu',
        serial: link?.kind === 'modbus-rtu' ? link.serial : (defaultLink('modbus-rtu') as SerialLinkConfig),
        frameDelay: String(link && 'interFrameDelay' in link ? link.interFrameDelay : 0),
        host: link && 'host' in link ? link.host : '',
        port: String(link?.kind === 'modbus-tcp' || link?.kind === 'bacnet-ip' ? link.port : 502),
        listen: link && 'listen' in link ? link.listen : 'all',
        ip: link && 'ip' in link ? link.ip : (defaultLink('bacnet-ip') as IpLinkConfig),
        timeoutMs: String(s && 'timeoutMs' in s ? s.timeoutMs : 1000),
        retries: String(s && 'retries' in s ? s.retries : 0),
        interval: String(s?.role === 'bacnet-client' ? s.intervalMs : 1000),
        priority: String(s?.role === 'bacnet-client' ? s.writePriority : 16),
        network: String(s?.role === 'bacnet-server' ? s.network : 1000),
    }
}

/** Опросы, точки и имитаторы диалог не трогает — переносятся из сохранённого подключения. */
function toInput(d: Draft, s: BenchSession | null): BenchSessionInput {
    const name = d.name.trim()
    if (d.kind === 'bacnet-ip' && d.role === 'server') {
        return {
            role: 'bacnet-server',
            name,
            link: { kind: 'bacnet-ip', port: Number(d.port) },
            network: Number(d.network),
            devices: s?.role === 'bacnet-server' ? s.devices : [],
        }
    }
    if (d.kind === 'bacnet-ip') {
        return {
            role: 'bacnet-client',
            name,
            link: { kind: 'bacnet-ip', ip: d.ip, port: Number(d.port) },
            timeoutMs: Number(d.timeoutMs),
            retries: Number(d.retries),
            intervalMs: Number(d.interval),
            writePriority: Number(d.priority),
            points: s?.role === 'bacnet-client' ? s.points : [],
        }
    }
    const polls = s && 'polls' in s ? s.polls : []
    if (d.role === 'server') {
        return {
            role: 'server',
            name,
            link: d.kind === 'modbus-rtu' ? { kind: d.kind, serial: d.serial } : { kind: 'modbus-tcp', port: Number(d.port), listen: d.listen },
            polls,
            devices: s?.role === 'server' ? s.devices : [],
        }
    }
    return {
        role: 'client',
        name,
        link:
            d.kind === 'modbus-rtu'
                ? { kind: d.kind, serial: d.serial, interFrameDelay: Number(d.frameDelay) }
                : { kind: 'modbus-tcp', host: d.host.trim(), port: Number(d.port) },
        timeoutMs: Number(d.timeoutMs),
        retries: Number(d.retries),
        polls,
    }
}

interface SessionDialogProps {
    open: boolean
    /** null — новое подключение. */
    session: BenchSession | null
    onClose: () => void
    onSaved: (session: BenchSession) => void
}

/** Подключение стенда: клиент (опрос) или сервер (отвечает как устройство), COM-порт с форматом линии, Modbus TCP или BACnet/IP. */
export function SessionDialog({ open, session, onClose, onSaved }: SessionDialogProps) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const resources = useSystemResources(open)
    const [draft, setDraft] = useState<Draft>(() => toDraft(session))
    const [saving, setSaving] = useState(false)
    const id = useId()

    useEffect(() => {
        if (open) setDraft(toDraft(session))
    }, [open, session])

    // Новое RTU-подключение без порта — первый свободный из найденных
    useEffect(() => {
        if (!open || session || draft.kind !== 'modbus-rtu' || draft.serial.port) return
        const free = resources.ports.find((p) => !p.busyBy) ?? resources.ports[0]
        if (free) setDraft((d) => ({ ...d, serial: { ...d.serial, port: free.path } }))
    }, [open, session, draft.kind, draft.serial.port, resources.ports])

    // Новое BACnet-подключение без интерфейса — первый подходящий из найденных
    useEffect(() => {
        if (!open || session || draft.kind !== 'bacnet-ip' || draft.ip.interfaceName) return
        const iface = sortInterfaces(resources.interfaces).find((i) => !i.isApipa)
        if (iface) {
            setDraft((d) => ({
                ...d,
                ip: { type: 'ip', interfaceName: iface.name, network: iface.cidr, ...(iface.mac ? { interfaceFingerprint: { macAddress: iface.mac } } : {}) },
            }))
        }
    }, [open, session, draft.kind, draft.ip.interfaceName, resources.interfaces])

    const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
    const server = draft.role === 'server'
    const bacnet = draft.kind === 'bacnet-ip'
    const missing =
        bacnet && !server
            ? !draft.ip.interfaceName || !draft.ip.network
            : draft.kind === 'modbus-rtu'
              ? !draft.serial.port
              : server
                ? !draft.port.trim()
                : !draft.host.trim()
    // Протокол BACnet/IP задаётся при создании: у него свои роли
    const kinds: Array<{ value: Kind; label: string }> = [
        { value: 'modbus-rtu', label: 'Modbus RTU' },
        { value: 'modbus-tcp', label: 'Modbus TCP' },
        ...(session ? [] : [{ value: 'bacnet-ip' as const, label: 'BACnet/IP' }]),
    ]

    const save = async () => {
        setSaving(true)
        try {
            const input = toInput(draft, session)
            const { session: saved } = session ? await benchApi.update(session.id, input) : await benchApi.create(input)
            onSaved(saved)
            onClose()
        } catch (e) {
            showError(e)
        } finally {
            setSaving(false)
        }
    }

    const portField = (
        <FormField label={t(draft.kind === 'bacnet-ip' ? 'bench.udpPort' : 'bench.tcpPort')} htmlFor={`${id}-port`}>
            <Input id={`${id}-port`} inputMode="numeric" value={draft.port} onChange={(e) => set({ port: e.target.value })} />
        </FormField>
    )

    return (
        <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>{t(session ? 'bench.edit' : 'bench.new')}</DialogTitle>
                </DialogHeader>

                <form
                    className="space-y-4"
                    onSubmit={(e) => {
                        e.preventDefault()
                        if (!missing) void save()
                    }}
                >
                    {/* Роль задаётся при создании: у клиента и сервера разные опросы и таблицы */}
                    {!session && (
                        <FormField label={t('bench.role')} hint={t(server ? (bacnet ? 'bench.role.serverHintBacnet' : 'bench.role.serverHint') : 'bench.role.clientHint')}>
                            <Segmented<Role>
                                label={t('bench.role')}
                                value={draft.role}
                                options={[
                                    { value: 'client', label: t(bacnet ? 'bench.role.clientBacnet' : 'bench.role.client') },
                                    { value: 'server', label: t(bacnet ? 'bench.role.serverBacnet' : 'bench.role.server') },
                                ]}
                                onChange={(role) => set({ role })}
                            />
                        </FormField>
                    )}

                    {session?.link.kind !== 'bacnet-ip' && (
                        <FormField label={t('bench.protocol')}>
                            <Segmented<Kind>
                                label={t('bench.protocol')}
                                value={draft.kind}
                                options={kinds}
                                onChange={(kind) => set({ kind, ...(session ? {} : KIND_DEFAULTS[kind]) })}
                            />
                        </FormField>
                    )}

                    {bacnet && server ? (
                        <div className="grid grid-cols-2 gap-3">
                            {portField}
                            <FormField label={t('bench.bacnet.network')} htmlFor={`${id}-network`}>
                                <Input id={`${id}-network`} inputMode="numeric" value={draft.network} onChange={(e) => set({ network: e.target.value })} />
                            </FormField>
                            <p className="col-span-2 -mt-1 text-xs text-muted-foreground">{t('bench.bacnet.networkHint')}</p>
                        </div>
                    ) : bacnet ? (
                        <>
                            <LinkFields kind="bacnet-ip" link={draft.ip} errors={{}} resources={resources} onChange={(link) => set({ ip: link as IpLinkConfig })} />
                            <div className="grid grid-cols-2 gap-3">
                                {portField}
                                <FormField label={t('bench.bacnet.interval')} htmlFor={`${id}-interval`}>
                                    <Input id={`${id}-interval`} inputMode="numeric" value={draft.interval} onChange={(e) => set({ interval: e.target.value })} />
                                </FormField>
                            </div>
                            <FormField label={t('bench.bacnet.priority')} hint={t('bench.bacnet.priorityHint')} htmlFor={`${id}-priority`}>
                                <Input id={`${id}-priority`} inputMode="numeric" className="w-24" value={draft.priority} onChange={(e) => set({ priority: e.target.value })} />
                            </FormField>
                        </>
                    ) : draft.kind === 'modbus-rtu' ? (
                        <>
                            <LinkFields
                                kind="modbus-rtu"
                                link={draft.serial}
                                errors={{}}
                                resources={resources}
                                onChange={(link) => set({ serial: link as SerialLinkConfig })}
                            />
                            {!server && (
                                <FormField label={t('bench.frameDelay')} htmlFor={`${id}-delay`}>
                                    <Input id={`${id}-delay`} inputMode="numeric" value={draft.frameDelay} onChange={(e) => set({ frameDelay: e.target.value })} />
                                </FormField>
                            )}
                        </>
                    ) : server ? (
                        <div className="grid grid-cols-[6rem_1fr] gap-3">
                            {portField}
                            <FormField label={t('bench.listen')}>
                                <Segmented<Listen>
                                    label={t('bench.listen')}
                                    value={draft.listen}
                                    options={[
                                        { value: 'all', label: t('bench.listen.all') },
                                        { value: 'local', label: t('bench.listen.local') },
                                    ]}
                                    onChange={(listen) => set({ listen })}
                                />
                            </FormField>
                        </div>
                    ) : (
                        <div className="grid grid-cols-[1fr_6rem] gap-3">
                            <FormField label={t('bench.host')} htmlFor={`${id}-host`}>
                                <Input id={`${id}-host`} value={draft.host} placeholder="192.168.0.10" onChange={(e) => set({ host: e.target.value })} />
                            </FormField>
                            {portField}
                        </div>
                    )}

                    {!server && (
                        <div className="grid grid-cols-2 gap-3">
                            <FormField label={t('bench.timeout')} htmlFor={`${id}-timeout`}>
                                <Input id={`${id}-timeout`} inputMode="numeric" value={draft.timeoutMs} onChange={(e) => set({ timeoutMs: e.target.value })} />
                            </FormField>
                            <FormField label={t('bench.retries')} htmlFor={`${id}-retries`}>
                                <Input id={`${id}-retries`} inputMode="numeric" value={draft.retries} onChange={(e) => set({ retries: e.target.value })} />
                            </FormField>
                        </div>
                    )}

                    <FormField label={t('bench.name')} htmlFor={`${id}-name`}>
                        <Input id={`${id}-name`} value={draft.name} placeholder={t('bench.namePlaceholder')} maxLength={60} onChange={(e) => set({ name: e.target.value })} />
                    </FormField>

                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            {t('common.cancel')}
                        </Button>
                        <Button type="submit" disabled={missing || saving}>
                            {t(session ? 'bench.save' : 'bench.create')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
