'use client'

import { useEffect, useRef, useState } from 'react'
import { Radar, X, Check, AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import type { ProjectDevice } from '@core/models'
import { randomUUID } from '@lib/utils'
import { useProjectStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@components/ui/dialog'

// =============================================================================
// ТИПЫ
// =============================================================================

interface ScanDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
}

interface ScanProgressEvent {
    total: number
    scanned: number
    found: number
    currentSlaveId?: number
    currentIp?: string
}

interface FoundDeviceEvent {
    slaveId?: number
    ip?: string
    unitId?: number
    identification: {
        method: 'deviceId' | 'fingerprint' | 'none'
        profileKey: string | null
    }
}

type ScanEvent =
    | { type: 'progress'; data: ScanProgressEvent }
    | { type: 'found'; data: FoundDeviceEvent }
    | { type: 'done'; data: { devices: FoundDeviceEvent[] } }
    | { type: 'error'; data: { message: string } }
    | { type: 'cancelled'; data: unknown }

// =============================================================================
// КОМПОНЕНТ
// =============================================================================

export function ScanDialog({ open, onOpenChange }: ScanDialogProps) {
    const { t } = useTranslation()
    const fileName = useProjectStore((s) => s.fileName)
    const addDevice = useProjectStore((s) => s.addDevice)

    const [progress, setProgress] = useState<ScanProgressEvent | null>(null)
    const [found, setFound] = useState<FoundDeviceEvent[]>([])
    const [done, setDone] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [scanning, setScanning] = useState(false)

    const abortRef = useRef<AbortController | null>(null)

    // ===========================================================================
    // ЗАПУСК
    // ===========================================================================

    useEffect(() => {
        if (!open || !fileName) return

        setProgress(null)
        setFound([])
        setDone(false)
        setError(null)
        setScanning(true)

        const controller = new AbortController()
        abortRef.current = controller

        void (async () => {
            // Берём актуальный проект из стора в момент запуска,
            // чтобы не зависеть от sessionManager на бэкенде, который держит
            // устаревший снимок проекта (созданный при открытии).
            const project = useProjectStore.getState().project
            if (!project) {
                setError('Проект не загружен')
                setScanning(false)
                setDone(true)
                return
            }

            // Формируем тело запроса из актуальных настроек окружения
            const env = project.environment
            const body: Record<string, unknown> = {}

            if (env.type === 'tcp') {
                body.network = env.tcp.network
                body.port = env.tcp.port
                body.unitId = env.tcp.unitId
                body.timeout = env.tcp.scan?.timeout ?? 1500
                body.concurrency = env.tcp.scan?.concurrency ?? 10
            } else if (env.type === 'rtu') {
                body.timeout = env.rtu.scan?.timeout ?? 500
                body.retries = env.rtu.scan?.retries ?? 0
            }

            try {
                const response = await fetch(
                    `/api/projects/${encodeURIComponent(fileName)}/scan/stream`,
                    {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(body),
                        signal: controller.signal,
                    }
                )

                if (!response.ok) {
                    const errBody = await response.json().catch(() => null)
                    throw new Error(errBody?.error?.message ?? `HTTP ${response.status}`)
                }

                const reader = response.body?.getReader()
                if (!reader) throw new Error('Stream not available')

                const decoder = new TextDecoder()
                let buffer = ''

                while (true) {
                    const { done: readerDone, value } = await reader.read()
                    if (readerDone) break

                    buffer += decoder.decode(value, { stream: true })

                    // SSE-события разделяются двойным переводом строки
                    const parts = buffer.split('\n\n')
                    buffer = parts.pop() ?? ''

                    for (const part of parts) {
                        if (!part.startsWith('data: ')) continue
                        const json = part.slice(6)
                        try {
                            const event: ScanEvent = JSON.parse(json)
                            handleEvent(event)
                        } catch {
                            // игнорируем сбойные события
                        }
                    }
                }
            } catch (e) {
                if ((e as Error).name === 'AbortError') {
                    // отменено пользователем — молча выходим
                    return
                }
                setError((e as Error).message)
            } finally {
                setScanning(false)
                setDone(true)
            }
        })()

        return () => {
            controller.abort()
            abortRef.current = null
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, fileName])

    function handleEvent(event: ScanEvent) {
        switch (event.type) {
            case 'progress':
                setProgress(event.data)
                break
            case 'found':
                setFound((prev) => [...prev, event.data])
                break
            case 'done':
                setDone(true)
                break
            case 'cancelled':
                setDone(true)
                break
            case 'error':
                setError(event.data.message)
                break
        }
    }

    // ===========================================================================
    // ОТМЕНА
    // ===========================================================================

    function handleCancel() {
        abortRef.current?.abort()
        setDone(true)
        setScanning(false)
    }

    // ===========================================================================
    // ДОБАВЛЕНИЕ В ПРОЕКТ
    // ===========================================================================

    function handleAccept() {
        const project = useProjectStore.getState().project
        if (!project) return

        const now = new Date().toISOString()
        let addedCount = 0

        for (const device of found) {
            let address: import('@core/models').Address | null = null
            if (device.slaveId !== undefined) {
                address = { slaveId: device.slaveId }
            } else if (device.ip) {
                address = { ip: device.ip, unitId: device.unitId ?? 1 }
            }
            if (!address) continue

            const addr = address
            const exists = project.devices.some((d) => {
                if ('slaveId' in d.address && 'slaveId' in addr) {
                    return d.address.slaveId === addr.slaveId
                }
                if ('ip' in d.address && 'ip' in addr) {
                    return d.address.ip === addr.ip && d.address.unitId === addr.unitId
                }
                return false
            })
            if (exists) continue

            const profile = device.identification.profileKey
            const isUnknown = device.identification.method === 'none' || !profile

            if (isUnknown) {
                const newDevice: ProjectDevice = {
                    id: randomUUID(),
                    name: t('device.unknown'),
                    enabled: true,
                    address,
                    profileRef: null,
                    byteOrder: null,
                    status: 'unknown',
                    discovery: { method: 'scan', identifiedAt: now },
                    lastSeenAt: now,
                    values: {},
                    notes: '',
                }
                addDevice(newDevice)
            } else {
                const method: 'deviceId' | 'fingerprint' =
                    device.identification.method === 'deviceId'
                        ? 'deviceId'
                        : 'fingerprint'

                const newDevice: ProjectDevice = {
                    id: randomUUID(),
                    name: t('device.unknown'),
                    enabled: true,
                    address,
                    profileRef: profile,
                    byteOrder: { swapBytes: false, swapWords: false },
                    status: 'identified',
                    discovery: { method, identifiedAt: now },
                    lastSeenAt: now,
                    values: {},
                    notes: '',
                }
                addDevice(newDevice)
            }
            addedCount++
        }

        if (addedCount > 0) {
            toast.success(t('device.addedCount', { count: addedCount }))
        } else {
            toast.info(t('device.noNewDevices'))
        }

        onOpenChange(false)
    }

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    const progressPercent =
        progress && progress.total > 0
            ? Math.min(100, Math.round((progress.scanned / progress.total) * 100))
            : 0

    return (
        <Dialog
            open={open}
            onOpenChange={(v) => (!scanning || done ? onOpenChange(v) : undefined)}
        >
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Radar className="h-5 w-5" />
                        {t('scan.title')}
                    </DialogTitle>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    {!error && (
                        <div className="space-y-2">
                            <div className="flex justify-between text-sm">
                <span>
                  {progress
                      ? t('scan.progress', {
                          scanned: progress.scanned,
                          total: progress.total,
                      })
                      : t('scan.starting')}
                </span>
                                <span className="font-mono text-muted-foreground">
                  {progressPercent}%
                </span>
                            </div>

                            <div className="h-2 bg-muted rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-primary transition-all duration-300"
                                    style={{ width: `${progressPercent}%` }}
                                />
                            </div>

                            {progress && progress.currentIp && (
                                <div className="text-xs text-muted-foreground font-mono">
                                    {progress.currentIp}
                                </div>
                            )}

                            {progress && progress.found > 0 && (
                                <div className="text-sm text-status-online">
                                    {t('scan.found', { count: progress.found })}
                                </div>
                            )}
                        </div>
                    )}

                    {error && (
                        <div className="flex items-start gap-2 p-3 bg-destructive/10 border border-destructive/30 rounded text-sm">
                            <AlertCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
                            <span>{error}</span>
                        </div>
                    )}

                    {found.length > 0 ? (
                        <div className="border rounded-md max-h-64 overflow-auto">
                            {found.map((device, i) => {
                                const address =
                                    device.slaveId !== undefined
                                        ? `slaveId=${device.slaveId}`
                                        : `${device.ip}:${device.unitId ?? 1}`
                                const isUnknown = device.identification.method === 'none'

                                return (
                                    <div
                                        key={i}
                                        className="flex items-center gap-2 px-3 py-2 border-b last:border-b-0 text-sm"
                                    >
                                        {isUnknown ? (
                                            <AlertCircle className="h-3.5 w-3.5 text-status-warning shrink-0" />
                                        ) : (
                                            <Check className="h-3.5 w-3.5 text-status-online shrink-0" />
                                        )}
                                        <span className="font-mono text-xs text-muted-foreground">
            {address}
          </span>
                                        <span className="flex-1 truncate">
            {isUnknown
                ? t('device.unknown')
                : device.identification.profileKey ?? ''}
          </span>
                                    </div>
                                )
                            })}
                        </div>
                    ) : (
                        done &&
                        !error && (
                            <div className="flex items-center gap-2 p-4 border border-dashed rounded-md text-sm text-muted-foreground">
                                <AlertCircle className="h-4 w-4 shrink-0" />
                                <span>{t('scan.nothingFound')}</span>
                            </div>
                        )
                    )}
                </div>

                <DialogFooter>
                    {scanning && !done ? (
                        <Button variant="outline" onClick={handleCancel}>
                            <X className="h-4 w-4" />
                            {t('scan.cancel')}
                        </Button>
                    ) : (
                        <>
                            <Button variant="outline" onClick={() => onOpenChange(false)}>
                                {t('common.close')}
                            </Button>
                            {found.length > 0 && (
                                <Button onClick={handleAccept}>
                                    {t('device.addToProject', { count: found.length })}
                                </Button>
                            )}
                        </>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}