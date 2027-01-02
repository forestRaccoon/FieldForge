'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, CircleDashed, Loader2, Radar, Square } from 'lucide-react'
import { toast } from 'sonner'
import {
    MAX_SCAN_HOSTS,
    describeLink,
    formatDeviceAddress,
    getCidrHostCount,
    getDeviceAddressKey,
    parseCidr,
    type AddressFieldSpec,
} from '@core/models'
import type { ScanProgress } from '@core/protocols'
import type { AddDeviceRequest, ScanResultItem, ScanStreamEvent } from '@core/runtime/types'
import { catalogApi, isAbortError, runtimeApi } from '@lib/api'
import { isLineUp, useEnvironment, useProjectStore, useSimulated } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { describeError } from '@lib/i18n/errors'
import { cn } from '@lib/utils'
import { useTranslation, type Translate } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { FormField } from '@components/setup/FormField'
import { NumberInput } from '@components/setup/NumberInput'

type Phase = 'setup' | 'running' | 'done'
const NONE = '__none__'
const ADD_BATCH = 255

function checkInt(v: number, min: number, max: number, t: Translate): string | null {
    if (!Number.isInteger(v)) return t('setup.error.integer')
    if (v < min) return t('setup.error.min', { min })
    if (v > max) return t('setup.error.max', { max })
    return null
}

function formatDuration(ms: number, t: Translate): string {
    const seconds = Math.ceil(ms / 1000)
    return seconds < 60 ? t('scan.sec', { value: seconds }) : t('scan.min', { value: Math.ceil(seconds / 60) })
}

interface ScanDialogProps {
    /** Линия (порт ПК), которую сканировать; null — диалог закрыт. */
    environmentId: string | null
    onClose: () => void
}

export function ScanDialog({ environmentId, onClose }: ScanDialogProps) {
    const { t, tp } = useTranslation()
    const showError = useErrorToast()
    const open = environmentId !== null
    const onOpenChange = (v: boolean) => !v && onClose()
    const env = useEnvironment(environmentId)
    const simulated = useSimulated()
    const connected = useProjectStore((s) => (environmentId ? isLineUp(s.connections[environmentId]) : false)) && !simulated

    const [phase, setPhase] = useState<Phase>('setup')
    const [from, setFrom] = useState(1)
    const [to, setTo] = useState(247)
    const [network, setNetwork] = useState('')
    const [unitId, setUnitId] = useState(1)
    const [timeout, setTimeoutMs] = useState(500)

    const [progress, setProgress] = useState<ScanProgress | null>(null)
    const [items, setItems] = useState<ScanResultItem[]>([])
    const [selected, setSelected] = useState<Record<string, boolean>>({})
    const [chosen, setChosen] = useState<Record<string, string>>({})
    const [error, setError] = useState<string | null>(null)
    const [cancelled, setCancelled] = useState(false)
    const [names, setNames] = useState<Record<string, string>>({})
    const [adding, setAdding] = useState(false)
    const abortRef = useRef<AbortController | null>(null)

    // Настройки берутся из окружения в момент открытия
    const wasOpen = useRef(false)
    useEffect(() => {
        if (open && !wasOpen.current && env) {
            setPhase('setup')
            setProgress(null)
            setItems([])
            setSelected({})
            setChosen({})
            setError(null)
            setCancelled(false)
            setTimeoutMs(env.scan.timeout)
            if (env.kind === 'modbus-rtu') {
                setFrom(env.scan.range[0])
                setTo(env.scan.range[1])
            }
            if (env.kind === 'modbus-tcp') {
                setNetwork(env.link.network)
                setUnitId(env.scan.unitId)
            }
            catalogApi
                .profiles()
                .then((data) => {
                    const map: Record<string, string> = {}
                    for (const e of data.entries) {
                        for (const v of e.versions) map[v.key] = `${e.vendor} ${e.model} · v${v.version}`
                    }
                    setNames(map)
                })
                .catch(() => setNames({}))
        }
        wasOpen.current = open
    }, [open, env])

    // Закрытие диалога или уход со страницы — сканирование останавливается
    useEffect(() => () => abortRef.current?.abort(), [])

    // --- проверка и оценка времени ---
    const { request, formError, estimateMs } = useMemo(() => {
        if (!env) return { request: null, formError: null, estimateMs: 0 }
        if (env.kind === 'modbus-rtu') {
            const err =
                checkInt(from, 1, 247, t) ??
                checkInt(to, 1, 247, t) ??
                (from > to ? t('setup.error.range') : null) ??
                checkInt(timeout, 20, 10_000, t)
            return {
                request: err ? null : { range: [from, to], timeout },
                formError: err,
                estimateMs: (to - from + 1) * timeout * (env.scan.retries + 1),
            }
        }
        if (env.kind === 'modbus-tcp') {
            const cidr = parseCidr(network)
            const hosts = cidr ? getCidrHostCount(cidr.prefix) : 0
            const err = !cidr
                ? t('setup.error.networkInvalid')
                : hosts > MAX_SCAN_HOSTS
                    ? t('setup.network.tooLarge', { max: MAX_SCAN_HOSTS })
                    : checkInt(unitId, 0, 255, t) ?? checkInt(timeout, 50, 10_000, t)
            return {
                request: err ? null : { network, unitId, timeout },
                formError: err,
                estimateMs: Math.ceil(hosts / env.scan.concurrency) * timeout,
            }
        }
        return { request: { timeout }, formError: null, estimateMs: timeout }
    }, [env, from, to, network, unitId, timeout, t])

    if (!env) return null
    const environment = env
    const keyOf = (item: ScanResultItem) => getDeviceAddressKey(item.address, environment)

    function remember(item: ScanResultItem) {
        const key = keyOf(item)
        setSelected((s) => (key in s ? s : { ...s, [key]: !item.existingDeviceId }))
        setChosen((c) => (key in c ? c : { ...c, [key]: item.identification.candidates[0] ?? NONE }))
    }

    function handleEvent(event: ScanStreamEvent) {
        switch (event.type) {
            case 'progress':
                setProgress(event.progress)
                break
            case 'found':
                setItems((prev) => [...prev.filter((i) => keyOf(i) !== keyOf(event.item)), event.item])
                remember(event.item)
                break
            case 'done':
                setItems(event.items)
                event.items.forEach(remember)
                setCancelled(event.cancelled)
                break
            case 'error':
                setError(describeError(event.error, t))
                break
        }
    }

    async function start() {
        if (!request) return
        const controller = new AbortController()
        abortRef.current = controller
        setPhase('running')
        setItems([])
        setSelected({})
        setChosen({})
        setProgress(null)
        setError(null)
        setCancelled(false)
        try {
            await runtimeApi.scan(environment.id, request as Record<string, unknown>, handleEvent, controller.signal)
        } catch (e) {
            if (isAbortError(e)) setCancelled(true)
            else setError(describeError(e, t))
        } finally {
            abortRef.current = null
            setPhase('done')
        }
    }

    function stop() {
        abortRef.current?.abort()
    }

    function close(next: boolean) {
        if (!next) abortRef.current?.abort()
        if (!adding) onOpenChange(next)
    }

    const fresh = items.filter((i) => !i.existingDeviceId)
    const toAdd = fresh.filter((i) => selected[keyOf(i)])

    async function addSelected() {
        if (toAdd.length === 0) return
        setAdding(true)
        try {
            const requests: AddDeviceRequest[] = toAdd.map((i) => {
                const ref = chosen[keyOf(i)]
                const profileRef = ref && ref !== NONE ? ref : null
                return {
                    address: i.address,
                    profileRef,
                    // Без профиля опознание потом идёт по протоколу этой линии
                    protocols: [environment.kind],
                    environmentId: environment.id,
                    method: profileRef ? (i.identification.method ?? 'scan') : 'scan',
                }
            })
            const ids: string[] = []
            for (let n = 0; n < requests.length; n += ADD_BATCH) {
                const { deviceIds } = await runtimeApi.addDevices(requests.slice(n, n + ADD_BATCH))
                ids.push(...deviceIds)
            }
            if (ids[0]) useProjectStore.getState().selectDevice(ids[0])
            toast.success(tp('scan.added', ids.length))
            onOpenChange(false)
        } catch (e) {
            showError(e)
        } finally {
            setAdding(false)
        }
    }

    const percent = progress && progress.total > 0 ? Math.min(100, Math.round((progress.scanned / progress.total) * 100)) : 0
    const rangeField: AddressFieldSpec = { name: 'slaveId', type: 'int', min: 1, max: 247 }

    return (
        <Dialog open={open} onOpenChange={close}>
            <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Radar className="h-5 w-5" />
                        {t('scan.title')}
                    </DialogTitle>
                    <DialogDescription>{t('scan.text', { link: describeLink(env.link) })}</DialogDescription>
                </DialogHeader>

                {/* --- настройки --- */}
                {phase === 'setup' && (
                    <div className="space-y-4">
                        {env.kind === 'modbus-rtu' && (
                            <FormField label={t('scan.range')} hint={`${rangeField.min}…${rangeField.max}`}>
                                <div className="flex items-center gap-2">
                                    <NumberInput value={from} onChange={setFrom} className="w-28" />
                                    <span className="text-muted-foreground">—</span>
                                    <NumberInput value={to} onChange={setTo} className="w-28" />
                                </div>
                            </FormField>
                        )}
                        {env.kind === 'modbus-tcp' && (
                            <div className="grid grid-cols-3 gap-3">
                                <FormField label={t('scan.network')} className="col-span-2">
                                    <Input
                                        value={network}
                                        onChange={(e) => setNetwork(e.target.value.trim())}
                                        className="font-mono"
                                        placeholder="192.168.1.0/24"
                                    />
                                </FormField>
                                <FormField label={t('scan.unitId')}>
                                    <NumberInput value={unitId} onChange={setUnitId} />
                                </FormField>
                            </div>
                        )}
                        <FormField label={t('scan.timeout')} hint={t('setup.hint.scanTimeout')} className="max-w-xs">
                            <NumberInput value={timeout} onChange={setTimeoutMs} />
                        </FormField>

                        {formError ? (
                            <p className="text-xs text-destructive">{formError}</p>
                        ) : (
                            <p className="text-xs text-muted-foreground">
                                {t('scan.estimate', { time: formatDuration(estimateMs, t) })}
                            </p>
                        )}
                        {!connected && <p className="text-xs text-status-warning">{t(simulated ? 'simulation.scan' : 'tree.scanDisabled')}</p>}
                    </div>
                )}

                {/* --- ход и результаты --- */}
                {phase !== 'setup' && (
                    <div className="flex min-h-0 flex-1 flex-col gap-3">
                        <div className="space-y-1.5">
                            <div className="flex justify-between text-sm">
                                <span>
                                    {progress
                                        ? t('scan.progress', { scanned: progress.scanned, total: progress.total })
                                        : t('scan.waiting')}
                                </span>
                                <span className="font-mono text-muted-foreground">{percent}%</span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-muted">
                                <div
                                    className={cn('h-full transition-all duration-300', cancelled ? 'bg-status-warning' : 'bg-primary')}
                                    style={{ width: `${percent}%` }}
                                />
                            </div>
                            <div className="flex justify-between text-xs text-muted-foreground">
                                <span>{phase === 'running' && progress ? t('scan.current', { current: progress.current }) : ''}</span>
                                <span>
                                    {cancelled && `${t('scan.cancelled')} · `}
                                    {tp('scan.found', items.length)}
                                </span>
                            </div>
                        </div>

                        {error && (
                            <div className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
                                <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
                                {error}
                            </div>
                        )}

                        {items.length > 0 ? (
                            <div className="min-h-0 flex-1 overflow-y-auto rounded-md border">
                                <div className="sticky top-0 flex items-center gap-2 border-b bg-muted/80 px-3 py-1.5 text-xs font-medium text-muted-foreground backdrop-blur">
                                    <span className="w-4" />
                                    <span className="w-36">{t('scan.col.address')}</span>
                                    <span className="flex-1">{t('scan.col.device')}</span>
                                </div>
                                <div className="divide-y">
                                    {items.map((item) => {
                                        const key = keyOf(item)
                                        const exists = item.existingDeviceId !== null
                                        const { candidates, identity } = item.identification
                                        const info = identity
                                            ? [identity.vendorName, identity.productName ?? identity.modelName, identity.revision]
                                                .filter(Boolean)
                                                .join(' · ')
                                            : ''
                                        return (
                                            <div key={key} className={cn('flex items-center gap-2 px-3 py-2 text-sm', exists && 'opacity-60')}>
                                                <input
                                                    type="checkbox"
                                                    className="h-4 w-4"
                                                    disabled={exists}
                                                    checked={!exists && selected[key] === true}
                                                    onChange={(e) => setSelected((s) => ({ ...s, [key]: e.target.checked }))}
                                                />
                                                <span className="flex w-36 shrink-0 items-center gap-1.5 font-mono text-xs">
                                                    {candidates.length > 0 ? (
                                                        <CheckCircle2 className="h-3.5 w-3.5 text-status-online" />
                                                    ) : (
                                                        <CircleDashed className="h-3.5 w-3.5 text-muted-foreground" />
                                                    )}
                                                    {formatDeviceAddress(item.address, environment)}
                                                </span>
                                                <span className="min-w-0 flex-1">
                                                    {exists ? (
                                                        <span className="text-xs italic text-muted-foreground">{t('scan.exists')}</span>
                                                    ) : candidates.length === 0 ? (
                                                        <span className="block text-xs">
                                                            <span className="italic text-muted-foreground">{t('scan.notIdentified')}</span>
                                                            {info && (
                                                                <span className="block truncate text-muted-foreground">
                                                                    {t('scan.reported', { info })}
                                                                </span>
                                                            )}
                                                        </span>
                                                    ) : candidates.length === 1 ? (
                                                        <span className="block truncate">{names[candidates[0]] ?? candidates[0]}</span>
                                                    ) : (
                                                        <Select
                                                            value={chosen[key] ?? NONE}
                                                            onValueChange={(v) => setChosen((c) => ({ ...c, [key]: v }))}
                                                        >
                                                            <SelectTrigger className="h-7 text-xs">
                                                                <SelectValue />
                                                            </SelectTrigger>
                                                            <SelectContent>
                                                                {candidates.map((c) => (
                                                                    <SelectItem key={c} value={c}>
                                                                        {names[c] ?? c}
                                                                    </SelectItem>
                                                                ))}
                                                                <SelectItem value={NONE}>{t('scan.noProfile')}</SelectItem>
                                                            </SelectContent>
                                                        </Select>
                                                    )}
                                                </span>
                                            </div>
                                        )
                                    })}
                                </div>
                            </div>
                        ) : (
                            phase === 'done' &&
                            !error && (
                                <div className="rounded-md border border-dashed p-4 text-sm">
                                    <div className="font-medium">{t('scan.nothing')}</div>
                                    <div className="text-xs text-muted-foreground">{t('scan.nothingHint')}</div>
                                </div>
                            )
                        )}

                        {phase === 'done' && fresh.length > 1 && (
                            <div className="flex gap-3 text-xs">
                                <button
                                    type="button"
                                    className="text-primary hover:underline"
                                    onClick={() => setSelected(Object.fromEntries(fresh.map((i) => [keyOf(i), true])))}
                                >
                                    {t('scan.selectAll')}
                                </button>
                                <button type="button" className="text-primary hover:underline" onClick={() => setSelected({})}>
                                    {t('scan.selectNone')}
                                </button>
                            </div>
                        )}
                    </div>
                )}

                <DialogFooter className="gap-2 sm:gap-0">
                    {phase === 'setup' && (
                        <>
                            <Button variant="outline" onClick={() => close(false)}>
                                {t('common.cancel')}
                            </Button>
                            <Button onClick={() => void start()} disabled={!request || !connected}>
                                <Radar className="h-4 w-4" />
                                {t('scan.start')}
                            </Button>
                        </>
                    )}
                    {phase === 'running' && (
                        <Button variant="outline" onClick={stop}>
                            <Square className="h-4 w-4" />
                            {t('scan.stop')}
                        </Button>
                    )}
                    {phase === 'done' && (
                        <>
                            <Button variant="ghost" className="sm:mr-auto" onClick={() => setPhase('setup')} disabled={adding}>
                                {t('scan.again')}
                            </Button>
                            <Button variant="outline" onClick={() => close(false)} disabled={adding}>
                                {t('common.close')}
                            </Button>
                            <Button onClick={() => void addSelected()} disabled={adding || toAdd.length === 0}>
                                {adding && <Loader2 className="h-4 w-4 animate-spin" />}
                                {tp('scan.add', toAdd.length)}
                            </Button>
                        </>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}