'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { api, ApiClientError } from '@lib/api'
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

// =============================================================================
// ТИПЫ
// =============================================================================

interface NewProjectDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    onCreated: (fileName: string) => void
}

interface ComPortInfo {
    path: string
    manufacturer?: string
}

type EnvironmentType = 'rtu' | 'tcp'

// =============================================================================
// КОМПОНЕНТ
// =============================================================================

export function NewProjectDialog({
                                     open,
                                     onOpenChange,
                                     onCreated,
                                 }: NewProjectDialogProps) {
    const { t } = useTranslation()

    const [name, setName] = useState('')
    const [envType, setEnvType] = useState<EnvironmentType>('rtu')
    const [busy, setBusy] = useState(false)

    // RTU
    const [ports, setPorts] = useState<ComPortInfo[]>([])
    const [selectedPort, setSelectedPort] = useState('')
    const [baudRate, setBaudRate] = useState(9600)

    // TCP
    const [interfaces, setInterfaces] = useState<NetworkInterfaceInfo[]>([])
    const [selectedInterface, setSelectedInterface] = useState('')

    // ===========================================================================
    // ОТКРЫТИЕ/ЗАКРЫТИЕ ДИАЛОГА
    // ===========================================================================

    function handleOpenChange(nextOpen: boolean) {
        if (nextOpen) {
            // Сброс формы при открытии
            setName('')
            setEnvType('rtu')
            setSelectedPort('')
            setSelectedInterface('')
        }
        onOpenChange(nextOpen)
    }

    // ===========================================================================
    // ЗАГРУЗКА СПИСКОВ
    // ===========================================================================

    useEffect(() => {
        if (!open) return

        void (async () => {
            try {
                const [portsData, interfacesData] = await Promise.all([
                    api.get<ComPortInfo[]>('/api/system/ports'),
                    api.get<NetworkInterfaceInfo[]>('/api/system/interfaces'),
                ])

                setPorts(portsData)
                setInterfaces(interfacesData)

                if (portsData.length > 0) setSelectedPort(portsData[0].path)

                // Автовыбор первого НЕ-APIPA интерфейса
                const sortedIfaces = sortInterfaces(interfacesData)
                const firstUsable = sortedIfaces.find((i) => !i.isApipa)
                if (firstUsable) setSelectedInterface(firstUsable.name)
            } catch {
                toast.error(t('newProject.loadInterfacesError'))
            }
        })()
    }, [open, t])

    // ===========================================================================
    // СОЗДАНИЕ
    // ===========================================================================

    async function handleCreate() {
        if (!name.trim()) {
            toast.error(t('newProject.nameRequired'))
            return
        }

        setBusy(true)
        try {
            const environment =
                envType === 'rtu'
                    ? {
                        type: 'rtu' as const,
                        rtu: {
                            port: selectedPort,
                            baudRate,
                            dataBits: 8,
                            parity: 'none',
                            stopBits: 1,
                            timeout: 1000,
                            retries: 2,
                            interFrameDelay: 0,
                        },
                    }
                    : {
                        type: 'tcp' as const,
                        tcp: {
                            network:
                                interfaces.find((i) => i.name === selectedInterface)?.cidr ??
                                '',
                            interfaceName: selectedInterface,
                            port: 502,
                            unitId: 1,
                            timeout: 1000,
                            concurrency: 50,
                        },
                    }

            const result = await api.post<{ fileName: string }>('/api/projects', {
                name: name.trim(),
                environment,
                saveImmediately: true,
            })

            toast.success(t('project.created', { name: name.trim() }))
            onCreated(result.fileName)
        } catch (e) {
            const message =
                e instanceof ApiClientError ? e.message : t('newProject.createError')
            toast.error(message)
        } finally {
            setBusy(false)
        }
    }

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{t('newProject.title')}</DialogTitle>
                    <DialogDescription>{t('newProject.description')}</DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    {/* Имя */}
                    <div className="space-y-2">
                        <Label htmlFor="project-name">{t('project.name')}</Label>
                        <Input
                            id="project-name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder={t('newProject.namePlaceholder')}
                            autoFocus
                        />
                    </div>

                    {/* Тип окружения */}
                    <div className="space-y-2">
                        <Label>{t('newProject.connectionType')}</Label>
                        <Select
                            value={envType}
                            onValueChange={(v) => setEnvType(v as EnvironmentType)}
                        >
                            <SelectTrigger>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="rtu">
                                    {t('newProject.connectionType.rtu')}
                                </SelectItem>
                                <SelectItem value="tcp">
                                    {t('newProject.connectionType.tcp')}
                                </SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    {/* RTU */}
                    {envType === 'rtu' && (
                        <>
                            <div className="space-y-2">
                                <Label>{t('newProject.comPort')}</Label>
                                {ports.length === 0 ? (
                                    <p className="text-sm text-muted-foreground">
                                        {t('newProject.noComPorts')}
                                    </p>
                                ) : (
                                    <Select value={selectedPort} onValueChange={setSelectedPort}>
                                        <SelectTrigger>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {ports.map((port) => (
                                                <SelectItem key={port.path} value={port.path}>
                                                    {port.path}
                                                    {port.manufacturer ? ` — ${port.manufacturer}` : ''}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                )}
                            </div>

                            <div className="space-y-2">
                                <Label>{t('newProject.baudRate')}</Label>
                                <Select
                                    value={String(baudRate)}
                                    onValueChange={(v) => setBaudRate(Number(v))}
                                >
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {[1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200].map(
                                            (rate) => (
                                                <SelectItem key={rate} value={String(rate)}>
                                                    {t('newProject.baudRate.unit', { rate })}
                                                </SelectItem>
                                            )
                                        )}
                                    </SelectContent>
                                </Select>
                            </div>
                        </>
                    )}

                    {/* TCP */}
                    {envType === 'tcp' && (
                        <div className="space-y-2">
                            <Label>{t('newProject.networkInterface')}</Label>
                            {interfaces.length === 0 ? (
                                <p className="text-sm text-muted-foreground">
                                    {t('newProject.noInterfaces')}
                                </p>
                            ) : (
                                <Select
                                    value={selectedInterface}
                                    onValueChange={setSelectedInterface}
                                >
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {sortInterfaces(interfaces).map((iface) => (
                                            <SelectItem
                                                key={iface.name}
                                                value={iface.name}
                                                disabled={iface.isApipa}
                                                className={cn(
                                                    iface.isApipa && 'text-muted-foreground opacity-60',
                                                    iface.isVirtual &&
                                                    !iface.isApipa &&
                                                    'text-muted-foreground'
                                                )}
                                            >
                                                {formatInterfaceLabel(iface, t)}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            )}
                        </div>
                    )}
                </div>

                <DialogFooter>
                    <Button
                        variant="outline"
                        onClick={() => handleOpenChange(false)}
                        disabled={busy}
                    >
                        {t('common.cancel')}
                    </Button>
                    <Button
                        onClick={() => void handleCreate()}
                        disabled={busy || !name.trim()}
                    >
                        {busy ? t('newProject.creating') : t('newProject.create')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}