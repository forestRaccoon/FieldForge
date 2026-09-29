'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { api } from '@lib/api'
import { useProjectStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Label } from '@components/ui/label'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@components/ui/dialog'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@components/ui/select'
import { cn } from '@lib/utils'
import { sortInterfaces, formatInterfaceLabel } from '@lib/utils/interfaces'
import type { NetworkInterfaceInfo } from '@core/system'

interface EnvironmentDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
}

interface ComPortInfo {
    path: string
    manufacturer?: string
}

export function EnvironmentDialog({
                                      open,
                                      onOpenChange,
                                  }: EnvironmentDialogProps) {
    const { t } = useTranslation()
    const project = useProjectStore((s) => s.project)
    const updateEnvironment = useProjectStore((s) => s.updateEnvironment)
    const markDirty = useProjectStore((s) => s.markDirty)

    const [ports, setPorts] = useState<ComPortInfo[]>([])
    const [interfaces, setInterfaces] = useState<NetworkInterfaceInfo[]>([])

    // RTU
    const [port, setPort] = useState('')
    const [baudRate, setBaudRate] = useState(9600)
    const [dataBits, setDataBits] = useState<7 | 8>(8)
    const [parity, setParity] = useState<'none' | 'even' | 'odd'>('none')
    const [stopBits, setStopBits] = useState<1 | 2>(1)
    const [timeout, setTimeoutValue] = useState(1000)
    const [retries, setRetries] = useState(2)
    const [interFrameDelay, setInterFrameDelay] = useState(0)
    const [rtuMaxRead, setRtuMaxRead] = useState(10)

    // TCP
    const [network, setNetwork] = useState('')
    const [interfaceName, setInterfaceName] = useState('')
    const [tcpPort, setTcpPort] = useState(502)
    const [unitId, setUnitId] = useState(1)
    const [tcpTimeout, setTcpTimeout] = useState(1000)
    const [tcpMaxRead, setTcpMaxRead] = useState(100)

    // Scan
    const [scanTimeout, setScanTimeout] = useState(1500)
    const [scanConcurrency, setScanConcurrency] = useState(10)

    // ===========================================================================
    // ОТКРЫТИЕ / ЗАКРЫТИЕ
    // ===========================================================================

    function handleOpenChange(nextOpen: boolean) {
        if (nextOpen && project) {
            if (project.environment.type === 'rtu') {
                const rtu = project.environment.rtu
                setPort(rtu.port)
                setBaudRate(rtu.baudRate)
                setDataBits(rtu.dataBits)
                setParity(rtu.parity)
                setStopBits(rtu.stopBits)
                setTimeoutValue(rtu.timeout)
                setRetries(rtu.retries)
                setInterFrameDelay(rtu.interFrameDelay ?? 0)
                setRtuMaxRead(rtu.maxReadRegisters ?? 10)
            } else {
                const tcp = project.environment.tcp
                setNetwork(tcp.network)
                setInterfaceName(tcp.interfaceName)
                setTcpPort(tcp.port)
                setUnitId(tcp.unitId)
                setTcpTimeout(tcp.timeout)
                setTcpMaxRead(tcp.maxReadRegisters ?? 100)
                setScanTimeout(tcp.scan?.timeout ?? 1500)
                setScanConcurrency(tcp.scan?.concurrency ?? 10)
            }
        }
        onOpenChange(nextOpen)
    }

    useEffect(() => {
        if (!open || !project) return

        void (async () => {
            try {
                if (project.environment.type === 'rtu') {
                    const data = await api.get<ComPortInfo[]>('/api/system/ports')
                    setPorts(data)
                } else {
                    const data = await api.get<NetworkInterfaceInfo[]>(
                        '/api/system/interfaces'
                    )
                    setInterfaces(data)
                }
            } catch {
                // не критично
            }
        })()
    }, [open, project])

    if (!project) return null

    const env = project.environment

    // ===========================================================================
    // СОХРАНЕНИЕ
    // ===========================================================================

    function handleApply() {
        if (!project) return

        if (env.type === 'rtu') {
            updateEnvironment({
                type: 'rtu',
                rtu: {
                    port,
                    portFingerprint: env.rtu.portFingerprint,
                    baudRate,
                    dataBits,
                    parity,
                    stopBits,
                    timeout,
                    retries,
                    interFrameDelay,
                    maxReadRegisters: rtuMaxRead,
                    scan: env.rtu.scan,
                },
            })
        } else {
            updateEnvironment({
                type: 'tcp',
                tcp: {
                    network,
                    interfaceName,
                    interfaceFingerprint: env.tcp.interfaceFingerprint,
                    port: tcpPort,
                    unitId,
                    timeout: tcpTimeout,
                    maxReadRegisters: tcpMaxRead,
                    concurrency: env.tcp.concurrency,
                    scan: {
                        timeout: scanTimeout,
                        concurrency: scanConcurrency,
                    },
                },
            })
        }

        markDirty()
        toast.success(t('environment.updated'))
        onOpenChange(false)
    }

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-auto">
                <DialogHeader>
                    <DialogTitle>{t('environment.title')}</DialogTitle>
                    <DialogDescription>
                        {env.type === 'rtu'
                            ? t('environment.rtuHint')
                            : t('environment.tcpHint')}
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    {/* ==================== RTU ==================== */}
                    {env.type === 'rtu' && (
                        <>
                            <div className="space-y-2">
                                <Label>{t('environment.port')}</Label>
                                {ports.length === 0 ? (
                                    <Input
                                        value={port}
                                        onChange={(e) => setPort(e.target.value)}
                                        placeholder="COM3"
                                    />
                                ) : (
                                    <Select value={port} onValueChange={setPort}>
                                        <SelectTrigger>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {ports.map((p) => (
                                                <SelectItem key={p.path} value={p.path}>
                                                    {p.path}
                                                    {p.manufacturer ? ` — ${p.manufacturer}` : ''}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                )}
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-2">
                                    <Label>{t('environment.baudRate')}</Label>
                                    <Select
                                        value={String(baudRate)}
                                        onValueChange={(v) => setBaudRate(Number(v))}
                                    >
                                        <SelectTrigger>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {[1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200].map(
                                                (r) => (
                                                    <SelectItem key={r} value={String(r)}>
                                                        {t('environment.baudRate.unit', { rate: r })}
                                                    </SelectItem>
                                                )
                                            )}
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div className="space-y-2">
                                    <Label>{t('environment.dataBits')}</Label>
                                    <Select
                                        value={String(dataBits)}
                                        onValueChange={(v) => setDataBits(Number(v) as 7 | 8)}
                                    >
                                        <SelectTrigger>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="7">7</SelectItem>
                                            <SelectItem value="8">8</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div className="space-y-2">
                                    <Label>{t('environment.parity')}</Label>
                                    <Select
                                        value={parity}
                                        onValueChange={(v) =>
                                            setParity(v as 'none' | 'even' | 'odd')
                                        }
                                    >
                                        <SelectTrigger>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="none">
                                                {t('environment.parity.none')}
                                            </SelectItem>
                                            <SelectItem value="even">
                                                {t('environment.parity.even')}
                                            </SelectItem>
                                            <SelectItem value="odd">
                                                {t('environment.parity.odd')}
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div className="space-y-2">
                                    <Label>{t('environment.stopBits')}</Label>
                                    <Select
                                        value={String(stopBits)}
                                        onValueChange={(v) => setStopBits(Number(v) as 1 | 2)}
                                    >
                                        <SelectTrigger>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="1">1</SelectItem>
                                            <SelectItem value="2">2</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div className="space-y-2">
                                    <Label>{t('environment.timeout')}</Label>
                                    <Input
                                        type="number"
                                        value={timeout}
                                        onChange={(e) => setTimeoutValue(Number(e.target.value))}
                                        min={100}
                                    />
                                </div>

                                <div className="space-y-2">
                                    <Label>{t('environment.retries')}</Label>
                                    <Input
                                        type="number"
                                        value={retries}
                                        onChange={(e) => setRetries(Number(e.target.value))}
                                        min={0}
                                        max={10}
                                    />
                                </div>
                            </div>

                            <div className="space-y-2">
                                <Label>{t('environment.interFrameDelay')}</Label>
                                <Input
                                    type="number"
                                    value={interFrameDelay}
                                    onChange={(e) => setInterFrameDelay(Number(e.target.value))}
                                    min={0}
                                />
                                <p className="text-xs text-muted-foreground">
                                    {t('environment.interFrameDelayHint')}
                                </p>
                            </div>

                            {/* Максимум регистров при чтении */}
                            <div className="space-y-2">
                                <Label>{t('environment.maxReadRegisters')}</Label>
                                <Input
                                    type="number"
                                    value={rtuMaxRead}
                                    onChange={(e) => setRtuMaxRead(Number(e.target.value))}
                                    min={1}
                                    max={125}
                                />
                                <p className="text-xs text-muted-foreground">
                                    {t('environment.maxReadRegistersHint')}
                                </p>
                            </div>
                        </>
                    )}

                    {/* ==================== TCP ==================== */}
                    {env.type === 'tcp' && (
                        <>
                            <div className="space-y-2">
                                <Label>{t('environment.interface')}</Label>
                                {interfaces.length === 0 ? (
                                    <Input
                                        value={interfaceName}
                                        onChange={(e) => setInterfaceName(e.target.value)}
                                        placeholder="Ethernet"
                                    />
                                ) : (
                                    <Select
                                        value={interfaceName}
                                        onValueChange={(v) => {
                                            setInterfaceName(v)
                                            const iface = interfaces.find((i) => i.name === v)
                                            if (iface) setNetwork(iface.cidr)
                                        }}
                                    >
                                        <SelectTrigger>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {sortInterfaces(interfaces).map((i) => (
                                                <SelectItem
                                                    key={i.name}
                                                    value={i.name}
                                                    disabled={i.isApipa}
                                                    className={cn(
                                                        i.isApipa && 'text-muted-foreground opacity-60',
                                                        i.isVirtual &&
                                                        !i.isApipa &&
                                                        'text-muted-foreground'
                                                    )}
                                                >
                                                    {formatInterfaceLabel(i, t)}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                )}
                            </div>

                            <div className="space-y-2">
                                <Label>{t('environment.network')}</Label>
                                <Input
                                    value={network}
                                    onChange={(e) => setNetwork(e.target.value)}
                                    placeholder="192.168.1.0/24"
                                />
                                <p className="text-xs text-muted-foreground">
                                    {t('environment.networkHint')}
                                </p>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-2">
                                    <Label>{t('environment.modbusPort')}</Label>
                                    <Input
                                        type="number"
                                        value={tcpPort}
                                        onChange={(e) => setTcpPort(Number(e.target.value))}
                                        min={1}
                                        max={65535}
                                    />
                                </div>

                                <div className="space-y-2">
                                    <Label>{t('environment.unitId')}</Label>
                                    <Input
                                        type="number"
                                        value={unitId}
                                        onChange={(e) => setUnitId(Number(e.target.value))}
                                        min={1}
                                        max={247}
                                    />
                                </div>
                            </div>

                            <div className="space-y-2">
                                <Label>{t('environment.workTimeout')}</Label>
                                <Input
                                    type="number"
                                    value={tcpTimeout}
                                    onChange={(e) => setTcpTimeout(Number(e.target.value))}
                                    min={100}
                                />
                                <p className="text-xs text-muted-foreground">
                                    {t('environment.workTimeoutHint')}
                                </p>
                            </div>

                            <div className="space-y-2">
                                <Label>{t('environment.maxReadRegisters')}</Label>
                                <Input
                                    type="number"
                                    value={tcpMaxRead}
                                    onChange={(e) => setTcpMaxRead(Number(e.target.value))}
                                    min={1}
                                    max={125}
                                />
                                <p className="text-xs text-muted-foreground">
                                    {t('environment.maxReadRegistersHint')}
                                </p>
                            </div>

                            <div className="pt-2 border-t">
                                <h4 className="text-sm font-medium mb-3">
                                    {t('environment.scanSection')}
                                </h4>

                                <div className="grid grid-cols-2 gap-3">
                                    <div className="space-y-2">
                                        <Label>{t('environment.scanTimeout')}</Label>
                                        <Input
                                            type="number"
                                            value={scanTimeout}
                                            onChange={(e) => setScanTimeout(Number(e.target.value))}
                                            min={100}
                                        />
                                    </div>

                                    <div className="space-y-2">
                                        <Label>{t('environment.scanConcurrency')}</Label>
                                        <Input
                                            type="number"
                                            value={scanConcurrency}
                                            onChange={(e) =>
                                                setScanConcurrency(Number(e.target.value))
                                            }
                                            min={1}
                                            max={100}
                                        />
                                    </div>
                                </div>
                                <p className="text-xs text-muted-foreground mt-2">
                                    {t('environment.scanHint')}
                                </p>
                            </div>
                        </>
                    )}
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => handleOpenChange(false)}>
                        {t('common.cancel')}
                    </Button>
                    <Button onClick={handleApply}>{t('common.save')}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}