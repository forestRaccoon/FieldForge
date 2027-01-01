'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Cable, Eraser, Loader2, Play, Plug, Plus, Radar, Server, Settings2, Square, Trash2, Unplug } from 'lucide-react'
import {
    BENCH_MAX_DEVICES,
    BENCH_MAX_POLLS,
    describeLink,
    type BenchClientSession,
    type BenchPoll,
    type BenchServerSession,
    type BenchSession,
    type BenchSessionState,
    type BenchSimDevice,
} from '@core/models'
import { benchApi, toClientError } from '@lib/api'
import { useErrorToast } from '@lib/hooks'
import { confirmAction, useBenchStore } from '@lib/stores'
import { cn, uuidV4 } from '@lib/utils'
import { useTranslation, type Translate } from '@/messages'
import { Button } from '@components/ui/button'
import { Tip } from '@components/ui/tip'
import { AddDeviceDialog } from './AddDeviceDialog'
import { BacnetBody } from './BacnetPanel'
import { BacnetAddDeviceDialog, BacnetServerBody } from './BacnetServerPanel'
import { PollCard } from './PollCard'
import { SessionDialog } from './SessionDialog'
import { SimDeviceCard } from './SimDeviceCard'
import { TrafficLog } from './TrafficLog'

type Status = BenchSessionState['status']

const STATUS_DOT: Record<Status, string> = {
    stopped: 'bg-status-disabled',
    connecting: 'bg-status-warning motion-safe:animate-pulse',
    connected: 'bg-status-online',
    error: 'bg-status-error',
}

/** Порт и формат линии, адрес устройства или порт, который слушает сервер. */
function linkText(s: BenchSession): string {
    const link = s.link
    if (link.kind === 'modbus-rtu') return describeLink(link.serial)
    if (link.kind === 'bacnet-ip') return 'ip' in link ? `BACnet/IP ${link.ip.network}` : `BACnet/IP UDP ${link.port}`
    if ('host' in link) return `${link.host}:${link.port}`
    return `${link.listen === 'local' ? '127.0.0.1' : 'TCP'}:${link.port}`
}

const isServer = (s: BenchSession) => s.role === 'server' || s.role === 'bacnet-server'

/** У сервера свои слова состояния: «Работает», а не «На связи». */
const statusText = (s: BenchSession, status: Status, t: Translate) => t(`bench.${isServer(s) ? 'serverStatus' : 'status'}.${status}`)

/** Новый опрос (таблица) — у того же устройства, что и последний. */
const newPoll = (last: BenchPoll | undefined): BenchPoll => ({
    id: uuidV4(),
    unit: last?.unit ?? 1,
    area: 'holding',
    start: 0,
    count: 10,
    intervalMs: 1000,
    format: 'u16',
    byteOrder: { swapBytes: false, swapWords: false },
    writeMultiple: false,
    enabled: true,
})

/** Стенд связи: вкладки подключений, опросы (у сервера — имитаторы и таблицы) выбранного и журнал его кадров. */
export function BenchView() {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const { loaded, sessions, states, traffic, selectedId, select, putSession, clearTraffic } = useBenchStore()
    const [dialog, setDialog] = useState<{ session: BenchSession | null } | null>(null)
    const session = sessions.find((s) => s.id === selectedId) ?? null

    return (
        <div className="flex h-full min-h-0 flex-col">
            <header className="border-b px-6 pt-5">
                <h1 className="text-2xl font-semibold">{t('bench.title')}</h1>
                <p className="text-sm text-muted-foreground">{t('bench.subtitle')}</p>
                <div className="-mb-px mt-4 flex items-end gap-1 overflow-x-auto">
                    {sessions.map((s) => {
                        const status = states[s.id]?.status ?? 'stopped'
                        const active = s.id === selectedId
                        return (
                            <button
                                key={s.id}
                                type="button"
                                aria-current={active ? 'true' : undefined}
                                onClick={() => select(s.id)}
                                className={cn(
                                    'flex h-9 max-w-64 shrink-0 items-center gap-2 rounded-t-md border border-b-0 px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70',
                                    active ? 'border-border bg-background font-medium' : 'border-transparent text-muted-foreground hover:bg-accent hover:text-foreground'
                                )}
                            >
                                <span className={cn('h-2 w-2 shrink-0 rounded-full', STATUS_DOT[status])} />
                                {isServer(s) && <Server className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                                <span className="truncate">{s.name || linkText(s)}</span>
                                <span className="sr-only">
                                    {isServer(s) && `${t(s.role === 'server' ? 'bench.role.server' : 'bench.role.serverBacnet')}, `}
                                    {statusText(s, status, t)}
                                </span>
                            </button>
                        )
                    })}
                    {loaded && sessions.length > 0 && (
                        <Button variant="ghost" size="sm" className="mb-1 ml-1 shrink-0 text-muted-foreground" onClick={() => setDialog({ session: null })}>
                            <Plus className="h-3.5 w-3.5" />
                            {t('bench.add')}
                        </Button>
                    )}
                </div>
            </header>

            {!loaded ? (
                <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 motion-safe:animate-spin" />
                    {t('common.loading')}
                </div>
            ) : session ? (
                <SessionPane
                    key={session.id}
                    session={session}
                    state={states[session.id]}
                    onSave={async (next) => {
                        putSession(next)
                        try {
                            putSession((await benchApi.update(next.id, next)).session)
                        } catch (e) {
                            putSession(session)
                            showError(e)
                        }
                    }}
                    onSettings={() => setDialog({ session })}
                />
            ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
                    <Cable className="h-10 w-10 text-muted-foreground/60" strokeWidth={1.5} />
                    <h2 className="text-base font-medium">{t('bench.empty.title')}</h2>
                    <p className="max-w-md text-sm text-muted-foreground">{t('bench.empty.text')}</p>
                    <Button className="mt-2" onClick={() => setDialog({ session: null })}>
                        <Plus className="h-4 w-4" />
                        {t('bench.addFirst')}
                    </Button>
                </div>
            )}

            {session && (
                <TrafficLog
                    key={`log-${session.id}`}
                    lines={traffic[session.id] ?? []}
                    emptyText={t(isServer(session) ? 'bench.traffic.emptyServer' : 'bench.traffic.empty')}
                    onClear={() => clearTraffic(session.id)}
                />
            )}

            <SessionDialog
                open={dialog !== null}
                session={dialog?.session ?? null}
                onClose={() => setDialog(null)}
                onSaved={(saved) => {
                    putSession(saved)
                    select(saved.id)
                }}
            />
        </div>
    )
}

// =============================================================================
// ВЫБРАННОЕ ПОДКЛЮЧЕНИЕ
// =============================================================================

interface SessionPaneProps {
    session: BenchSession
    state: BenchSessionState | undefined
    onSave: (next: BenchSession) => Promise<void>
    onSettings: () => void
}

function SessionPane({ session, state, onSave, onSettings }: SessionPaneProps) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const [switching, setSwitching] = useState(false)
    const [adding, setAdding] = useState(false)
    const [discovering, setDiscovering] = useState(false)
    const server = isServer(session)
    const status = state?.status ?? 'stopped'
    const on = status !== 'stopped'
    const problem = state?.takenBy ? t('bench.takenBy', { name: state.takenBy }) : state?.error

    const details =
        session.role === 'server'
            ? [
                  linkText(session),
                  session.link.kind === 'modbus-tcp' && t('bench.server.clients', { n: state?.server?.clients ?? 0 }),
                  t('bench.server.stats', { requests: state?.server?.requests ?? 0, exceptions: state?.server?.exceptions ?? 0 }),
              ]
                  .filter(Boolean)
                  .join(' · ')
            : session.role === 'bacnet-server'
              ? `${linkText(session)} · ${t('bench.bacnet.serverStats', { requests: state?.server?.requests ?? 0, exceptions: state?.server?.exceptions ?? 0 })}`
              : session.role === 'bacnet-client'
                ? [
                      linkText(session),
                      `UDP ${session.link.port}`,
                      t('bench.timeoutShort', { ms: session.timeoutMs }),
                      t('bench.priorityShort', { priority: session.writePriority }),
                  ].join(' · ')
                : `${linkText(session)} · ${t('bench.timeoutShort', { ms: session.timeoutMs })}`

    const connect = async () => {
        try {
            await benchApi.connect(session.id)
        } catch (e) {
            const error = toClientError(e)
            if (error.code !== 'port-busy') throw e
            const yes = await confirmAction({
                title: t('bench.takeover.title', { name: String(error.params.name ?? '') }),
                description: t('bench.takeover.text'),
                confirmText: t('bench.takeover'),
            })
            if (yes) await benchApi.connect(session.id, true)
        }
    }

    const toggle = async () => {
        setSwitching(true)
        try {
            if (on) await benchApi.disconnect(session.id)
            else await connect()
        } catch (e) {
            showError(e)
        } finally {
            setSwitching(false)
        }
    }

    const discover = async () => {
        setDiscovering(true)
        try {
            const { found } = await benchApi.discover(session.id)
            toast(t('bench.bacnet.found', { n: found }))
        } catch (e) {
            showError(e)
        } finally {
            setDiscovering(false)
        }
    }

    const remove = async () => {
        const yes = await confirmAction({
            title: t('bench.remove.confirm', { name: session.name || linkText(session) }),
            description: t(
                session.role === 'bacnet-server'
                    ? 'bench.remove.bacnetServerText'
                    : server
                      ? 'bench.remove.serverText'
                      : session.role === 'bacnet-client'
                        ? 'bench.remove.bacnetText'
                        : 'bench.remove.text'
            ),
            confirmText: t('common.delete'),
            destructive: true,
        })
        if (!yes) return
        try {
            await benchApi.remove(session.id)
        } catch (e) {
            showError(e)
        }
    }

    const addPoll = () => 'polls' in session && void onSave({ ...session, polls: [...session.polls, newPoll(session.polls.at(-1))] })

    return (
        <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-6 py-2">
                <Button size="sm" variant={on ? 'outline' : 'default'} disabled={switching} onClick={() => void toggle()}>
                    {server ? on ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" /> : on ? <Unplug className="h-3.5 w-3.5" /> : <Plug className="h-3.5 w-3.5" />}
                    {t(server ? (on ? 'bench.stop' : 'bench.start') : on ? 'bench.disconnect' : 'bench.connect')}
                </Button>
                <div className="flex min-w-0 items-center gap-2 text-sm">
                    <span className={cn('h-2 w-2 shrink-0 rounded-full', STATUS_DOT[status])} />
                    <span className="font-medium">{statusText(session, status, t)}</span>
                    <span className="truncate font-mono text-xs text-muted-foreground">{details}</span>
                </div>
                {problem && (
                    <span className="min-w-0 truncate text-xs text-status-error" title={problem}>
                        {problem}
                    </span>
                )}
                <div className="ml-auto flex items-center gap-1">
                    {(session.role === 'server' || session.role === 'bacnet-server') && (
                        <Button size="sm" variant="outline" disabled={session.devices.length >= BENCH_MAX_DEVICES} onClick={() => setAdding(true)}>
                            <Plus className="h-3.5 w-3.5" />
                            {t('bench.device.add')}
                        </Button>
                    )}
                    {session.role === 'bacnet-client' && (
                        <Button size="sm" variant="outline" disabled={status !== 'connected' || discovering} onClick={() => void discover()}>
                            {discovering ? <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" /> : <Radar className="h-3.5 w-3.5" />}
                            {t('bench.bacnet.discover')}
                        </Button>
                    )}
                    {'polls' in session && (
                        <Button size="sm" variant="outline" disabled={session.polls.length >= BENCH_MAX_POLLS} onClick={addPoll}>
                            <Plus className="h-3.5 w-3.5" />
                            {t(server ? 'bench.table.add' : 'bench.poll.add')}
                        </Button>
                    )}
                    <ToolbarAction label={t('bench.settings')} onClick={onSettings}>
                        <Settings2 className="h-4 w-4" />
                    </ToolbarAction>
                    <ToolbarAction label={t('bench.resetCounters')} onClick={() => void benchApi.reset(session.id).catch(showError)}>
                        <Eraser className="h-4 w-4" />
                    </ToolbarAction>
                    <ToolbarAction label={t('bench.remove')} onClick={() => void remove()}>
                        <Trash2 className="h-4 w-4" />
                    </ToolbarAction>
                </div>
            </div>

            <div className="min-h-0 flex-1 overflow-auto px-6 py-4">
                {session.role === 'server' ? (
                    <ServerBody session={session} state={state} onSave={onSave} />
                ) : session.role === 'bacnet-server' ? (
                    <BacnetServerBody session={session} state={state} onSave={onSave} />
                ) : session.role === 'bacnet-client' ? (
                    <BacnetBody session={session} state={state} onSave={onSave} />
                ) : (
                    <ClientPolls session={session} state={state} onSave={onSave} />
                )}
            </div>

            {session.role === 'server' && (
                <AddDeviceDialog
                    open={adding}
                    takenUnits={session.devices.map((d) => d.unit)}
                    usedUnits={[...session.devices.map((d) => d.unit), ...session.polls.map((p) => p.unit)]}
                    onClose={() => setAdding(false)}
                    onAdd={(device) => void onSave({ ...session, devices: [...session.devices, device] })}
                />
            )}
            {session.role === 'bacnet-server' && (
                <BacnetAddDeviceDialog
                    open={adding}
                    taken={session.devices.map((d) => d.instance)}
                    onClose={() => setAdding(false)}
                    onAdd={(device) => void onSave({ ...session, devices: [...session.devices, device] })}
                />
            )}
        </>
    )
}

// =============================================================================
// КЛИЕНТ: ОПРОСЫ
// =============================================================================

interface BodyProps<S extends BenchSession> {
    session: S
    state: BenchSessionState | undefined
    onSave: (next: BenchSession) => Promise<void>
}

function ClientPolls({ session, state, onSave }: BodyProps<BenchClientSession>) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const setPolls = (polls: BenchPoll[]) => onSave({ ...session, polls })

    if (session.polls.length === 0) return <p className="py-10 text-center text-sm text-muted-foreground">{t('bench.poll.none')}</p>
    return (
        <div className="space-y-3">
            {session.polls.map((poll) => (
                <PollCard
                    key={poll.id}
                    poll={poll}
                    state={state?.polls[poll.id]}
                    connected={state?.status === 'connected'}
                    onChange={(next) => void setPolls(session.polls.map((p) => (p.id === poll.id ? next : p)))}
                    onRemove={() => void setPolls(session.polls.filter((p) => p.id !== poll.id))}
                    onWrite={async (address, values) => {
                        try {
                            await benchApi.write(session.id, { unit: poll.unit, area: poll.area, address, values, multiple: poll.writeMultiple })
                        } catch (e) {
                            showError(e)
                            throw e
                        }
                    }}
                />
            ))}
        </div>
    )
}

// =============================================================================
// СЕРВЕР: ИМИТАТОРЫ И ТАБЛИЦЫ
// =============================================================================

function ServerBody({ session, state, onSave }: BodyProps<BenchServerSession>) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const setPolls = (polls: BenchPoll[]) => onSave({ ...session, polls })
    const setDevices = (devices: BenchSimDevice[]) => onSave({ ...session, devices })

    if (session.devices.length === 0 && session.polls.length === 0) {
        return <p className="mx-auto max-w-xl py-10 text-center text-sm text-muted-foreground">{t('bench.server.none')}</p>
    }
    return (
        <div className="space-y-6">
            {session.devices.length > 0 && (
                <section className="space-y-3">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <h2 className="text-sm font-medium">{t('bench.devices')}</h2>
                        <p className="text-xs text-muted-foreground">{t('bench.devices.hint')}</p>
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(22rem,1fr))] gap-3">
                        {session.devices.map((d) => (
                            <SimDeviceCard
                                key={d.id}
                                device={d}
                                values={state?.devices?.[d.id]}
                                onChange={(next) => void setDevices(session.devices.map((x) => (x.id === d.id ? next : x)))}
                                onRemove={() => void setDevices(session.devices.filter((x) => x.id !== d.id))}
                                onSetParameter={(key, value) => void benchApi.setParameter(session.id, { deviceId: d.id, key, value }).catch(showError)}
                            />
                        ))}
                    </div>
                </section>
            )}
            {session.polls.length > 0 && (
                <section className="space-y-3">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <h2 className="text-sm font-medium">{t('bench.tables')}</h2>
                        <p className="text-xs text-muted-foreground">{t('bench.tables.hint')}</p>
                    </div>
                    {session.polls.map((poll) => (
                        <PollCard
                            key={poll.id}
                            server
                            poll={poll}
                            state={state?.polls[poll.id]}
                            connected={state?.status === 'connected'}
                            onChange={(next) => void setPolls(session.polls.map((p) => (p.id === poll.id ? next : p)))}
                            onRemove={() => void setPolls(session.polls.filter((p) => p.id !== poll.id))}
                            onWrite={async (address, values) => {
                                try {
                                    await benchApi.write(session.id, { unit: poll.unit, area: poll.area, address, values, multiple: false })
                                } catch (e) {
                                    showError(e)
                                    throw e
                                }
                            }}
                        />
                    ))}
                </section>
            )}
        </div>
    )
}

function ToolbarAction({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
    return (
        <Button variant="ghost" size="icon" aria-label={label} onClick={onClick} className="group/tip relative text-muted-foreground">
            {children}
            <Tip label={label} />
        </Button>
    )
}
