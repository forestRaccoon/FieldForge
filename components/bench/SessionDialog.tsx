'use client'

import { useEffect, useId, useState } from 'react'
import type { BenchServerLink, BenchSession, SerialLinkConfig } from '@core/models'
import { benchApi, type BenchSessionInput } from '@lib/api'
import { useErrorToast, useSystemResources } from '@lib/hooks'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Segmented } from '@components/ui/segmented'
import { FormField } from '@components/setup/FormField'
import { LinkFields } from '@components/setup/LinkFields'
import { defaultLink } from '@components/setup/environment-form'

type Role = BenchSession['role']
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
    timeoutMs: string
    retries: string
}

function toDraft(s: BenchSession | null): Draft {
    const link = s?.link
    return {
        role: s?.role ?? 'client',
        name: s?.name ?? '',
        kind: link?.kind ?? 'modbus-rtu',
        serial: link?.kind === 'modbus-rtu' ? link.serial : (defaultLink('modbus-rtu') as SerialLinkConfig),
        frameDelay: String(link && 'interFrameDelay' in link ? link.interFrameDelay : 0),
        host: link && 'host' in link ? link.host : '',
        port: String(link?.kind === 'modbus-tcp' ? link.port : 502),
        listen: link && 'listen' in link ? link.listen : 'all',
        timeoutMs: String(s?.role === 'client' ? s.timeoutMs : 1000),
        retries: String(s?.role === 'client' ? s.retries : 0),
    }
}

/** Опросы и имитаторы диалог не трогает — переносятся из сохранённого подключения. */
function toInput(d: Draft, s: BenchSession | null): BenchSessionInput {
    const name = d.name.trim()
    const polls = s?.polls ?? []
    if (d.role === 'server') {
        return {
            role: 'server',
            name,
            link: d.kind === 'modbus-rtu' ? { kind: d.kind, serial: d.serial } : { kind: d.kind, port: Number(d.port), listen: d.listen },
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
                : { kind: d.kind, host: d.host.trim(), port: Number(d.port) },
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

/** Подключение стенда: клиент (опрос) или сервер (отвечает как устройство), COM-порт с форматом линии или Modbus TCP. */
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

    const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
    const server = draft.role === 'server'
    const missing = draft.kind === 'modbus-rtu' ? !draft.serial.port : server ? !draft.port.trim() : !draft.host.trim()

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
        <FormField label={t('bench.tcpPort')} htmlFor={`${id}-port`}>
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
                        <FormField label={t('bench.role')} hint={t(server ? 'bench.role.serverHint' : 'bench.role.clientHint')}>
                            <Segmented<Role>
                                label={t('bench.role')}
                                value={draft.role}
                                options={[
                                    { value: 'client', label: t('bench.role.client') },
                                    { value: 'server', label: t('bench.role.server') },
                                ]}
                                onChange={(role) => set({ role })}
                            />
                        </FormField>
                    )}

                    <FormField label={t('bench.protocol')}>
                        <Segmented<Kind>
                            label={t('bench.protocol')}
                            value={draft.kind}
                            options={[
                                { value: 'modbus-rtu', label: 'Modbus RTU' },
                                { value: 'modbus-tcp', label: 'Modbus TCP' },
                            ]}
                            onChange={(kind) => set({ kind })}
                        />
                    </FormField>

                    {draft.kind === 'modbus-rtu' ? (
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
