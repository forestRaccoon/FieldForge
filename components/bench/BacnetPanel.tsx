'use client'

import { useState } from 'react'
import { ChevronDown, ChevronRight, Loader2, Pause, Play, Plus, Trash2, Undo2 } from 'lucide-react'
import {
    BACNET_COMMANDABLE_TYPES,
    BENCH_MAX_OBJECTS,
    BENCH_MAX_POINTS,
    bacnetObjectLabel,
    type BacnetIpAddress,
    type BenchBacnetDevice,
    type BenchBacnetObject,
    type BenchBacnetPoint,
    type BenchBacnetSession,
    type BenchPointState,
    type BenchSession,
    type BenchSessionState,
} from '@core/models'
import { benchApi, toClientError } from '@lib/api'
import { useErrorToast } from '@lib/hooks'
import { cn, uuidV4 } from '@lib/utils'
import { useTranslation } from '@/messages'
import { SearchInput } from '@components/ui/search-input'
import { bacnetUnitText, bacnetValueText } from './format'
import { IconAction } from './PollCard'

const sameDevice = (a: BacnetIpAddress, b: BacnetIpAddress) =>
    a.host === b.host && a.port === b.port && a.deviceInstance === b.deviceInstance && a.route?.network === b.route?.network && a.route?.mac === b.route?.mac

/** IP[:порт], за маршрутизатором — ещё сеть и MAC. */
const addressText = (a: BacnetIpAddress) => `${a.port ? `${a.host}:${a.port}` : a.host}${a.route ? ` → ${a.route.network}:${a.route.mac}` : ''}`

const FLAGS = [
    { bit: 1, key: 'bench.bacnet.flag.alarm', tone: 'text-status-error' },
    { bit: 2, key: 'bench.bacnet.flag.fault', tone: 'text-status-error' },
    { bit: 4, key: 'bench.bacnet.flag.overridden', tone: 'text-status-warning' },
    { bit: 8, key: 'bench.bacnet.flag.outOfService', tone: 'text-muted-foreground' },
] as const

interface BacnetBodyProps {
    session: BenchBacnetSession
    state: BenchSessionState | undefined
    onSave: (next: BenchSession) => Promise<void>
}

/** BACnet/IP: слева устройства последнего поиска с их объектами, справа — опрашиваемые точки. */
export function BacnetBody({ session, state, onSave }: BacnetBodyProps) {
    const { t } = useTranslation()
    const connected = state?.status === 'connected'
    const devices = state?.discovered ?? []
    const setPoints = (points: BenchBacnetPoint[]) => onSave({ ...session, points })
    const full = session.points.length >= BENCH_MAX_POINTS

    return (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(20rem,26rem)_1fr]">
            <section className="space-y-3">
                <SectionTitle title={t('bench.bacnet.devices')} hint={t('bench.bacnet.devices.hint')} />
                {devices.length === 0 ? (
                    <p className="py-6 text-sm text-muted-foreground">{t(connected ? 'bench.bacnet.devices.none' : 'bench.bacnet.devices.offline')}</p>
                ) : (
                    <ul className="divide-y rounded-md border">
                        {devices.map((d) => (
                            <DeviceRow
                                key={`${addressText(d.address)}#${d.address.deviceInstance}`}
                                sessionId={session.id}
                                device={d}
                                connected={connected}
                                added={(o) => session.points.some((p) => sameDevice(p.device, d.address) && p.objectType === o.objectType && p.instance === o.instance)}
                                full={full}
                                onAdd={(o) =>
                                    void setPoints([
                                        ...session.points,
                                        { id: uuidV4(), device: d.address, objectType: o.objectType, instance: o.instance, name: o.name ?? '', enabled: true },
                                    ])
                                }
                            />
                        ))}
                    </ul>
                )}
            </section>

            <section className="min-w-0 space-y-3">
                <SectionTitle title={t('bench.bacnet.points')} hint={t('bench.bacnet.points.hint', { priority: session.writePriority })} />
                {session.points.length === 0 ? (
                    <p className="py-6 text-sm text-muted-foreground">{t('bench.bacnet.points.none')}</p>
                ) : (
                    <div className="overflow-x-auto rounded-md border">
                        <table className="w-full text-sm">
                            <thead className="border-b text-left text-2xs text-muted-foreground">
                                <tr>
                                    <th className="px-3 py-1.5 font-normal">{t('bench.bacnet.col.object')}</th>
                                    <th className="px-3 py-1.5 font-normal">{t('bench.bacnet.col.device')}</th>
                                    <th className="px-3 py-1.5 text-right font-normal">{t('bench.bacnet.col.value')}</th>
                                    <th className="px-3 py-1.5 font-normal">{t('bench.bacnet.col.status')}</th>
                                    <th className="px-3 py-1.5">
                                        <span className="sr-only">{t('bench.bacnet.col.actions')}</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {session.points.map((p) => (
                                    <PointRow
                                        key={p.id}
                                        sessionId={session.id}
                                        point={p}
                                        priority={session.writePriority}
                                        state={state?.points?.[p.id]}
                                        connected={connected}
                                        onChange={(next) => void setPoints(session.points.map((x) => (x.id === p.id ? next : x)))}
                                        onRemove={() => void setPoints(session.points.filter((x) => x.id !== p.id))}
                                    />
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
        </div>
    )
}

export function SectionTitle({ title, hint }: { title: string; hint: string }) {
    return (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-sm font-medium">{title}</h2>
            <p className="text-xs text-muted-foreground">{hint}</p>
        </div>
    )
}

// =============================================================================
// УСТРОЙСТВО И ЕГО ОБЪЕКТЫ
// =============================================================================

interface Browse {
    loading: boolean
    error: string | null
    objects: BenchBacnetObject[]
    total: number
}

interface DeviceRowProps {
    sessionId: string
    device: BenchBacnetDevice
    connected: boolean
    added: (o: BenchBacnetObject) => boolean
    full: boolean
    onAdd: (o: BenchBacnetObject) => void
}

/** Строка устройства; раскрытие читает его object-list (один раз, «Обновить» — заново). */
function DeviceRow({ sessionId, device, connected, added, full, onAdd }: DeviceRowProps) {
    const { t } = useTranslation()
    const [open, setOpen] = useState(false)
    const [browse, setBrowse] = useState<Browse | null>(null)
    const [query, setQuery] = useState('')
    const a = device.address

    const load = async () => {
        setBrowse({ loading: true, error: null, objects: [], total: 0 })
        try {
            setBrowse({ loading: false, error: null, ...(await benchApi.browse(sessionId, a)) })
        } catch (e) {
            setBrowse({ loading: false, error: toClientError(e).message, objects: [], total: 0 })
        }
    }

    const toggle = () => {
        setOpen(!open)
        if (!open && !browse && connected) void load()
    }

    const q = query.trim().toLowerCase()
    const shown = browse?.objects.filter((o) => !q || `${bacnetObjectLabel(o.objectType, o.instance)} ${o.name ?? ''}`.toLowerCase().includes(q)) ?? []

    return (
        <li>
            <button
                type="button"
                aria-expanded={open}
                onClick={toggle}
                className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
            >
                {open ? <ChevronDown className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <ChevronRight className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
                <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                        <span className="font-mono text-xs text-muted-foreground">#{a.deviceInstance}</span>
                        <span className="truncate font-medium">{device.name ?? t('bench.bacnet.noName')}</span>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                        {[device.vendor ?? `vendor ${device.vendorId}`, device.model, addressText(a)].filter(Boolean).join(' · ')}
                    </span>
                </span>
            </button>

            {open && (
                <div className="border-t bg-muted/30 px-3 py-2">
                    {!browse ? (
                        <p className="text-xs text-muted-foreground">{t('bench.bacnet.devices.offline')}</p>
                    ) : browse.loading ? (
                        <p className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
                            {t('bench.bacnet.browsing')}
                        </p>
                    ) : browse.error ? (
                        <p className="text-xs text-status-error">{browse.error}</p>
                    ) : browse.objects.length === 0 ? (
                        <p className="text-xs text-muted-foreground">{t('bench.bacnet.noObjects')}</p>
                    ) : (
                        <div className="space-y-2">
                            {browse.objects.length > 8 && (
                                <SearchInput
                                    value={query}
                                    onChange={setQuery}
                                    placeholder={t('bench.bacnet.search')}
                                    counter={t('bench.device.found', { n: shown.length, total: browse.objects.length })}
                                />
                            )}
                            {browse.total > BENCH_MAX_OBJECTS && (
                                <p className="text-xs text-status-warning">{t('bench.bacnet.truncated', { n: BENCH_MAX_OBJECTS, total: browse.total })}</p>
                            )}
                            <ul className="max-h-72 divide-y overflow-y-auto rounded border bg-background">
                                {shown.map((o) => {
                                    const label = bacnetObjectLabel(o.objectType, o.instance)
                                    const inList = added(o)
                                    return (
                                        <li key={`${o.objectType}:${o.instance}`} className="flex min-h-8 items-center gap-2 pl-2">
                                            <span className="w-24 shrink-0 truncate font-mono text-xs text-muted-foreground">{label}</span>
                                            <span className="min-w-0 flex-1 truncate" title={o.name ?? undefined}>
                                                {o.name ?? '—'}
                                            </span>
                                            {inList ? (
                                                <span className="px-2 text-2xs text-muted-foreground">{t('bench.bacnet.inList')}</span>
                                            ) : (
                                                !full && (
                                                    <IconAction label={t('bench.bacnet.addPoint', { name: o.name ?? label })} onClick={() => onAdd(o)}>
                                                        <Plus className="h-4 w-4" />
                                                    </IconAction>
                                                )
                                            )}
                                        </li>
                                    )
                                })}
                            </ul>
                        </div>
                    )}
                    {connected && browse && !browse.loading && (
                        <button type="button" onClick={() => void load()} className="mt-2 text-xs text-primary hover:underline">
                            {t('bench.bacnet.reload')}
                        </button>
                    )}
                </div>
            )}
        </li>
    )
}

// =============================================================================
// ТОЧКА ОПРОСА
// =============================================================================

interface PointRowProps {
    sessionId: string
    point: BenchBacnetPoint
    /** Приоритет записи подключения — с него и снимается запись. */
    priority: number
    state: BenchPointState | undefined
    connected: boolean
    onChange: (next: BenchBacnetPoint) => void
    onRemove: () => void
}

function PointRow({ sessionId, point: p, priority, state, connected, onChange, onRemove }: PointRowProps) {
    const { t, locale } = useTranslation()
    const showError = useErrorToast()
    const label = bacnetObjectLabel(p.objectType, p.instance)
    const commandable = BACNET_COMMANDABLE_TYPES.includes(p.objectType)
    const type = state?.type ?? null
    const writable = connected && type !== null && type !== 'string' && type !== 'other'

    const write = async (value: number | null) => {
        try {
            await benchApi.writePoint(sessionId, { pointId: p.id, value })
        } catch (e) {
            showError(e)
            throw e
        }
    }

    return (
        <tr className={cn(!p.enabled && 'text-muted-foreground')}>
            <td className="max-w-64 px-3 py-1.5">
                <div className="font-mono text-xs text-muted-foreground">{label}</div>
                <div className="truncate" title={p.name}>
                    {p.name || '—'}
                </div>
            </td>
            <td className="whitespace-nowrap px-3 py-1.5 text-xs">
                <div className="font-mono">#{p.device.deviceInstance}</div>
                <div className="text-muted-foreground">{addressText(p.device)}</div>
            </td>
            <td className="px-3 py-1.5 text-right font-mono">
                <ValueCell
                    text={state ? bacnetValueText(state, p.objectType) : '—'}
                    raw={typeof state?.value === 'number' ? String(state.value) : typeof state?.value === 'boolean' ? (state.value ? '1' : '0') : ''}
                    unit={bacnetUnitText(state?.units, locale)}
                    writable={writable}
                    label={t('bench.bacnet.write', { name: p.name || label })}
                    invalidText={t('bench.bacnet.invalid')}
                    onWrite={write}
                />
            </td>
            <td className="px-3 py-1.5 text-xs">
                {state?.error ? (
                    <span className="line-clamp-2 text-status-error" title={state.error.message}>
                        {state.error.message}
                    </span>
                ) : (
                    <span className="flex flex-wrap gap-x-2">
                        {FLAGS.filter((f) => (state?.flags ?? 0) & f.bit).map((f) => (
                            <span key={f.bit} className={f.tone}>
                                {t(f.key)}
                            </span>
                        ))}
                        {state?.ms != null && <span className="text-muted-foreground">{t('bench.poll.ms', { ms: state.ms })}</span>}
                    </span>
                )}
            </td>
            <td className="px-2 py-1">
                <div className="flex justify-end">
                    {commandable && writable && (
                        <IconAction label={t('bench.bacnet.relinquish', { priority })} onClick={() => void write(null).catch(() => undefined)}>
                            <Undo2 className="h-4 w-4" />
                        </IconAction>
                    )}
                    <IconAction label={t(p.enabled ? 'bench.poll.pause' : 'bench.poll.resume')} onClick={() => onChange({ ...p, enabled: !p.enabled })}>
                        {p.enabled ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    </IconAction>
                    <IconAction label={t('bench.bacnet.removePoint')} onClick={onRemove}>
                        <Trash2 className="h-4 w-4" />
                    </IconAction>
                </div>
            </td>
        </tr>
    )
}

const parseNumber = (text: string) => {
    const v = Number(text.trim().replace(',', '.'))
    return text.trim() !== '' && Number.isFinite(v) ? v : null
}

interface ValueCellProps {
    text: string
    raw: string
    unit: string
    writable: boolean
    label: string
    invalidText: string
    onWrite: (value: number) => Promise<void>
}

/** Значение точки; записываемое — щелчок открывает поле, Enter пишет, Esc отменяет. */
export function ValueCell({ text, raw, unit, writable, label, invalidText, onWrite }: ValueCellProps) {
    const [draft, setDraft] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const value = draft === null ? null : parseNumber(draft)
    const invalid = draft !== null && draft.trim() !== '' && value === null

    const submit = async () => {
        if (value === null) return
        setBusy(true)
        try {
            await onWrite(value)
            setDraft(null)
        } catch {
            // ошибку показал onWrite; поле остаётся открытым — можно поправить и повторить
        } finally {
            setBusy(false)
        }
    }

    if (draft !== null) {
        return (
            <input
                autoFocus
                aria-label={label}
                title={invalid ? invalidText : label}
                value={draft}
                disabled={busy}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => !busy && setDraft(null)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') void submit()
                    if (e.key === 'Escape') setDraft(null)
                }}
                className={cn(
                    'w-28 rounded border bg-background px-1 text-right outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                    invalid ? 'border-status-error' : 'border-primary'
                )}
            />
        )
    }

    const content = (
        <>
            {text}
            {unit && <span className="ml-1 font-sans text-xs text-muted-foreground">{unit}</span>}
        </>
    )
    if (!writable) return <span className="whitespace-nowrap">{content}</span>
    return (
        <button
            type="button"
            aria-label={`${label}: ${text}`}
            onClick={() => setDraft(raw)}
            className="whitespace-nowrap rounded px-1 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        >
            {content}
        </button>
    )
}
