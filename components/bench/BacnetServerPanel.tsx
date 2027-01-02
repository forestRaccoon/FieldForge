'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Plus, Trash2 } from 'lucide-react'
import {
    BACNET_MAX_INSTANCE,
    BACNET_OBJECT_NAMES,
    BACNET_SIM_TYPES,
    BENCH_MAX_SIM_OBJECTS,
    bacnetObjectLabel,
    type BenchBacnetServerSession,
    type BenchBacnetSimDevice,
    type BenchBacnetSimObject,
    type BenchBacnetSimObjectState,
    type BenchBacnetSimState,
    type BenchSession,
    type BenchSessionState,
} from '@core/models'
import { benchApi } from '@lib/api'
import { useErrorToast, useProfileCatalog } from '@lib/hooks'
import { cn, uuidV4 } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Segmented } from '@components/ui/segmented'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { StateToggle } from '@components/ui/state-toggle'
import { FormField } from '@components/setup/FormField'
import { SectionTitle, ValueCell } from './BacnetPanel'
import { bacnetUnitText, bacnetValueText } from './format'
import { IconAction, NumberField } from './PollCard'

/** Тип значения объекта имитатора: analog — REAL, binary — ENUMERATED, multi-state — UNSIGNED. */
const valueType = (objectType: number) => ([0, 1, 2].includes(objectType) ? 'real' : [3, 4, 5].includes(objectType) ? 'enumerated' : 'unsigned')

interface BodyProps {
    session: BenchBacnetServerSession
    state: BenchSessionState | undefined
    onSave: (next: BenchSession) => Promise<void>
}

/** Сервер BACnet/IP: карточки устройств — своя таблица объектов или имитатор по профилю. */
export function BacnetServerBody({ session, state, onSave }: BodyProps) {
    const { t } = useTranslation()
    const setDevices = (devices: BenchBacnetSimDevice[]) => onSave({ ...session, devices })

    if (session.devices.length === 0) return <p className="mx-auto max-w-xl py-10 text-center text-sm text-muted-foreground">{t('bench.bacnetServer.none')}</p>
    return (
        <section className="space-y-3">
            <SectionTitle
                title={t('bench.bacnetServer.devices')}
                hint={t(session.devices.length > 1 ? 'bench.bacnetServer.routed' : 'bench.bacnetServer.direct', { network: session.network, port: session.link.port })}
            />
            <div className="grid grid-cols-[repeat(auto-fill,minmax(24rem,1fr))] items-start gap-3">
                {session.devices.map((d) => (
                    <SimCard
                        key={d.id}
                        sessionId={session.id}
                        device={d}
                        sim={state?.bacnetDevices?.[d.id]}
                        onChange={(next) => void setDevices(session.devices.map((x) => (x.id === d.id ? next : x)))}
                        onRemove={() => void setDevices(session.devices.filter((x) => x.id !== d.id))}
                    />
                ))}
            </div>
        </section>
    )
}

// =============================================================================
// УСТРОЙСТВО
// =============================================================================

interface SimCardProps {
    sessionId: string
    device: BenchBacnetSimDevice
    /** Состояние с сервера; undefined — устройство ещё собирается. */
    sim: BenchBacnetSimState | undefined
    onChange: (next: BenchBacnetSimDevice) => void
    onRemove: () => void
}

/** Номер, имя, «Работа» и «Авария», объекты со значениями (щелчок — задать); у своей таблицы объекты добавляются, переименовываются и удаляются. */
function SimCard({ sessionId, device, sim, onChange, onRemove }: SimCardProps) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const table = device.profile === null
    const setObjects = (objects: BenchBacnetSimObject[]) => onChange({ ...device, objects })

    const setValue = async (o: BenchBacnetSimObjectState, value: number) => {
        try {
            await benchApi.setObject(sessionId, { deviceId: device.id, objectType: o.objectType, instance: o.instance, value })
        } catch (e) {
            showError(e)
            throw e
        }
        if (o.priority !== null) toast(t('bench.bacnetServer.defaultSet', { priority: o.priority }))
    }

    return (
        <section className="flex min-w-0 flex-col rounded-lg border bg-card">
            <div className="flex flex-wrap items-end gap-2 border-b px-3 py-2">
                <NumberField
                    label={t('bench.bacnetServer.instance')}
                    hint={t('bench.bacnetServer.instanceHint')}
                    value={device.instance}
                    min={0}
                    max={BACNET_MAX_INSTANCE}
                    width="w-20"
                    onCommit={(instance) => onChange({ ...device, instance })}
                />
                <div className="min-w-0 flex-1">
                    <TextField label={t('bench.bacnetServer.name')} value={device.name} className="w-full text-sm font-medium" onCommit={(name) => onChange({ ...device, name })} />
                    <div className="truncate px-1 text-2xs text-muted-foreground">{table ? t('bench.bacnetServer.table') : (sim?.model ?? device.profile)}</div>
                </div>
                <div className="mb-0.5 flex items-center gap-1">
                    {sim?.hasStatus && (
                        <StateToggle tone="online" pressed={device.running} onClick={() => onChange({ ...device, running: !device.running })}>
                            {t('bench.device.running')}
                        </StateToggle>
                    )}
                    <StateToggle tone="error" pressed={device.fault} onClick={() => onChange({ ...device, fault: !device.fault })}>
                        {t('bench.device.fault')}
                    </StateToggle>
                    <IconAction label={t('bench.bacnetServer.remove')} onClick={onRemove}>
                        <Trash2 className="h-4 w-4" />
                    </IconAction>
                </div>
            </div>

            {!table && sim?.model === null ? (
                <p className="px-3 py-4 text-sm text-status-error">{t('bench.bacnetServer.noProfile', { key: device.profile ?? '' })}</p>
            ) : !sim ? (
                <p className="px-3 py-4 text-sm text-muted-foreground">{t('common.loading')}</p>
            ) : sim.objects.length === 0 ? (
                table && <p className="px-3 py-4 text-sm text-muted-foreground">{t('bench.bacnetServer.noObjects')}</p>
            ) : (
                <ul className="max-h-96 divide-y overflow-y-auto text-sm">
                    {sim.objects.map((o) => (
                        <ObjectRow
                            key={`${o.objectType}:${o.instance}`}
                            object={o}
                            table={table}
                            onSet={(value) => setValue(o, value)}
                            onRename={(name) => setObjects(device.objects.map((x) => (x.objectType === o.objectType && x.instance === o.instance ? { ...x, name } : x)))}
                            onRemove={() => setObjects(device.objects.filter((x) => x.objectType !== o.objectType || x.instance !== o.instance))}
                        />
                    ))}
                </ul>
            )}
            {table && <AddObject objects={device.objects} onAdd={(o) => setObjects([...device.objects, o])} />}
        </section>
    )
}

interface ObjectRowProps {
    object: BenchBacnetSimObjectState
    table: boolean
    onSet: (value: number) => Promise<void>
    onRename: (name: string) => void
    onRemove: () => void
}

function ObjectRow({ object: o, table, onSet, onRename, onRemove }: ObjectRowProps) {
    const { t, locale } = useTranslation()
    const label = bacnetObjectLabel(o.objectType, o.instance)
    const written = o.priority !== null ? t('bench.bacnetServer.written', { priority: o.priority }) : null

    return (
        <li className="flex min-h-9 items-center gap-2 pl-3 pr-1">
            <span className="w-14 shrink-0 font-mono text-xs text-muted-foreground">{label}</span>
            {table ? (
                <TextField label={t('bench.bacnetServer.objectName', { label })} value={o.name} className="min-w-0 flex-1" onCommit={onRename} />
            ) : (
                <span className="min-w-0 flex-1 truncate" title={o.name}>
                    {o.name}
                </span>
            )}
            {written && (
                <span title={written} className="shrink-0 rounded bg-status-warning/15 px-1.5 font-mono text-2xs font-medium text-status-warning">
                    P{o.priority}
                    <span className="sr-only">. {written}</span>
                </span>
            )}
            <span className="shrink-0 text-right font-mono">
                <ValueCell
                    text={bacnetValueText({ value: o.value, type: valueType(o.objectType) }, o.objectType)}
                    raw={String(o.value)}
                    unit={bacnetUnitText(o.units, locale)}
                    writable
                    label={t('bench.bacnetServer.set', { name: o.name })}
                    invalidText={t('bench.bacnet.invalid')}
                    onWrite={onSet}
                />
            </span>
            {table && (
                <IconAction label={t('bench.bacnetServer.removeObject', { label })} onClick={onRemove}>
                    <Trash2 className="h-4 w-4" />
                </IconAction>
            )}
        </li>
    )
}

/** Тип и «+ Объект»: номер — следующий у этого типа, имя — «AV 3». */
function AddObject({ objects, onAdd }: { objects: BenchBacnetSimObject[]; onAdd: (o: BenchBacnetSimObject) => void }) {
    const { t } = useTranslation()
    const [type, setType] = useState(2)

    const add = () => {
        const instance = Math.max(0, ...objects.filter((o) => o.objectType === type).map((o) => o.instance)) + 1
        onAdd({ objectType: type, instance, name: bacnetObjectLabel(type, instance) })
    }

    return (
        <div className="flex items-center gap-2 border-t px-3 py-2">
            <Select value={String(type)} onValueChange={(v) => setType(Number(v))}>
                <SelectTrigger aria-label={t('bench.bacnetServer.objectType')} className="h-7 w-24 text-xs">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {BACNET_SIM_TYPES.map((code) => (
                        <SelectItem key={code} value={String(code)}>
                            {BACNET_OBJECT_NAMES[code]}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <Button size="sm" variant="outline" className="h-7" disabled={objects.length >= BENCH_MAX_SIM_OBJECTS} onClick={add}>
                <Plus className="h-3.5 w-3.5" />
                {t('bench.bacnetServer.addObject')}
            </Button>
        </div>
    )
}

/** Текст: применяется по Enter или уходу с поля; пустой и Esc — прежний. */
function TextField({ label, value, className, onCommit }: { label: string; value: string; className?: string; onCommit: (value: string) => void }) {
    const [text, setText] = useState(value)
    const editing = useRef(false)
    const cancelled = useRef(false)
    useEffect(() => {
        if (!editing.current) setText(value)
    }, [value])

    const finish = (current: string) => {
        editing.current = false
        const next = current.trim()
        if (!cancelled.current && next && next !== value) onCommit(next)
        else setText(value)
        cancelled.current = false
    }

    return (
        <input
            aria-label={label}
            title={label}
            value={text}
            maxLength={64}
            onFocus={() => (editing.current = true)}
            onChange={(e) => setText(e.target.value)}
            onBlur={(e) => finish(e.currentTarget.value)}
            onKeyDown={(e) => {
                if (e.key === 'Escape') cancelled.current = true
                if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
            }}
            className={cn(
                'h-7 truncate rounded-md border border-transparent bg-transparent px-1 hover:border-input focus-visible:border-ring focus-visible:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25',
                className
            )}
        />
    )
}

// =============================================================================
// НОВОЕ УСТРОЙСТВО
// =============================================================================

type Source = 'table' | 'profile'

interface AddDeviceProps {
    open: boolean
    /** Номера устройств этого сервера. */
    taken: number[]
    onClose: () => void
    onAdd: (device: BenchBacnetSimDevice) => void
}

/** Новое устройство сервера BACnet: своя таблица или профиль каталога с BACnet/IP (последняя версия), номер и имя. */
export function BacnetAddDeviceDialog({ open, taken, onClose, onAdd }: AddDeviceProps) {
    const { t } = useTranslation()
    const { entries, loading } = useProfileCatalog(open)
    const [source, setSource] = useState<Source>('table')
    const [key, setKey] = useState('')
    const [instance, setInstance] = useState('1')
    const [name, setName] = useState('')
    const id = useId()

    const models = useMemo(
        () =>
            entries
                .map((e) => ({ label: `${e.vendor} ${e.model}`, model: e.model, version: e.versions[0] }))
                .filter((m) => m.version?.protocols.includes('bacnet-ip'))
                .sort((a, b) => a.label.localeCompare(b.label)),
        [entries]
    )

    useEffect(() => {
        if (!open) return
        setInstance(String(taken.length > 0 ? Math.max(...taken) + 1 : 1))
        setKey('')
        setName('')
        // Номер по умолчанию считается один раз при открытии
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open])

    const n = Number(instance)
    const instanceError =
        instance.trim() === '' || !Number.isInteger(n) || n < 0 || n > BACNET_MAX_INSTANCE
            ? t('bench.bacnetServer.instanceRange')
            : taken.includes(n)
              ? t('bench.bacnetServer.instanceTaken', { instance: n })
              : undefined
    const model = source === 'profile' ? models.find((m) => m.version.key === key) : undefined
    const defaultName = model?.model ?? `Device ${instance.trim()}`
    const ready = !instanceError && (source === 'table' || model !== undefined)

    return (
        <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>{t('bench.bacnetServer.new')}</DialogTitle>
                </DialogHeader>
                <form
                    className="space-y-4"
                    onSubmit={(e) => {
                        e.preventDefault()
                        if (!ready) return
                        onAdd({
                            id: uuidV4(),
                            instance: n,
                            name: (name.trim() || defaultName).slice(0, 64),
                            profile: model ? model.version.key : null,
                            running: false,
                            fault: false,
                            objects: [],
                        })
                        onClose()
                    }}
                >
                    <FormField label={t('bench.bacnetServer.source')}>
                        <Segmented<Source>
                            label={t('bench.bacnetServer.source')}
                            value={source}
                            options={[
                                { value: 'table', label: t('bench.bacnetServer.source.table') },
                                { value: 'profile', label: t('bench.bacnetServer.source.profile') },
                            ]}
                            onChange={setSource}
                        />
                    </FormField>
                    {source === 'profile' && (
                        <FormField label={t('bench.device.model')} hint={!loading && models.length === 0 ? t('bench.bacnetServer.noProfiles') : undefined}>
                            <Select value={key} onValueChange={setKey} disabled={models.length === 0}>
                                <SelectTrigger aria-label={t('bench.device.model')}>
                                    <SelectValue placeholder={t(loading ? 'common.loading' : 'bench.device.modelPlaceholder')} />
                                </SelectTrigger>
                                <SelectContent>
                                    {models.map((m) => (
                                        <SelectItem key={m.version.key} value={m.version.key}>
                                            {m.label} · v{m.version.version}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </FormField>
                    )}
                    <div className="grid grid-cols-[8rem_1fr] gap-3">
                        <FormField label={t('bench.bacnetServer.instance')} htmlFor={`${id}-instance`} error={instanceError}>
                            <Input id={`${id}-instance`} inputMode="numeric" value={instance} onChange={(e) => setInstance(e.target.value)} />
                        </FormField>
                        <FormField label={t('bench.bacnetServer.name')} htmlFor={`${id}-name`}>
                            <Input id={`${id}-name`} value={name} placeholder={defaultName} maxLength={64} onChange={(e) => setName(e.target.value)} />
                        </FormField>
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            {t('common.cancel')}
                        </Button>
                        <Button type="submit" disabled={!ready}>
                            {t('bench.device.create')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
