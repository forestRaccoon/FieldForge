'use client'

import { useState } from 'react'
import { RefreshCw, Radar, Plug, Unplug, Settings2 } from 'lucide-react'
import { toast } from 'sonner'
import { useProjectStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { useErrorMessage } from '@lib/hooks'
import { api } from '@lib/api'
import { Button } from '@components/ui/button'
import { cn } from '@lib/utils'
import { EnvironmentDialog } from './EnvironmentDialog'

interface EnvironmentPanelProps {
    onScan: () => void
}

export function EnvironmentPanel({ onScan }: EnvironmentPanelProps) {
    const { t } = useTranslation()
    const translateError = useErrorMessage()
    const project = useProjectStore((s) => s.project)
    const connectionState = useProjectStore((s) => s.connectionState)
    const transportDescription = useProjectStore((s) => s.transportDescription)
    const fileName = useProjectStore((s) => s.fileName)
    const setConnectionState = useProjectStore((s) => s.setConnectionState)

    const [envDialogOpen, setEnvDialogOpen] = useState(false)

    if (!project) return null

    const env = project.environment

    async function reconnect() {
        if (!fileName) return
        setConnectionState('connecting', transportDescription)
        try {
            const result = await api.post<{
                connectionState: string
                transportDescription: string | null
            }>(`/api/projects/${encodeURIComponent(fileName)}/open`)
            setConnectionState(result.connectionState as never, result.transportDescription)
            toast.success(t('connection.established'))
        } catch (e) {
            setConnectionState('error', null)
            toast.error(translateError(e))
        }
    }

    async function disconnect() {
        if (!fileName) return
        try {
            await api.post(`/api/projects/${encodeURIComponent(fileName)}/close`)
            setConnectionState('disconnected', null)
            toast.success(t('connection.closed'))
        } catch (e) {
            toast.error(translateError(e))
        }
    }

    const configLines: Array<{ label: string; value: string }> =
        env.type === 'rtu'
            ? [
                { label: t('environment.port'), value: env.rtu.port },
                {
                    label: t('environment.baudRate'),
                    value: t('environment.baudRate.unit', { rate: env.rtu.baudRate }),
                },
                {
                    label: 'Format',
                    value: `${env.rtu.dataBits}${parityLetter(env.rtu.parity)}${env.rtu.stopBits}`,
                },
                {
                    label: t('environment.timeout'),
                    value: `${env.rtu.timeout} ms`,
                },
            ]
            : [
                { label: t('environment.network'), value: env.tcp.network },
                { label: t('environment.interface'), value: env.tcp.interfaceName },
                { label: t('environment.modbusPort'), value: String(env.tcp.port) },
                { label: t('environment.unitId'), value: String(env.tcp.unitId) },
            ]

    return (
        <div className="border-b">
            <div className="px-3 py-2 flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <Plug
                        className={cn(
                            'h-3.5 w-3.5',
                            connectionState === 'connected' && 'text-status-online',
                            connectionState === 'connecting' && 'text-status-warning animate-pulse',
                            connectionState === 'error' && 'text-status-error',
                            connectionState === 'disconnected' && 'text-muted-foreground'
                        )}
                    />
                    <span className="text-sm font-medium">{t('project.connection')}</span>
                </div>

                <div className="flex items-center gap-1">
                    <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => setEnvDialogOpen(true)}
                        title={t('connection.changeSettings')}
                    >
                        <Settings2 className="h-3.5 w-3.5" />
                    </Button>

                    {connectionState === 'connected' ? (
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => void disconnect()}
                            title={t('connection.disconnect')}
                        >
                            <Unplug className="h-3.5 w-3.5" />
                        </Button>
                    ) : (
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => void reconnect()}
                            disabled={connectionState === 'connecting'}
                            title={t('connection.connect')}
                        >
                            <RefreshCw
                                className={cn(
                                    'h-3.5 w-3.5',
                                    connectionState === 'connecting' && 'animate-spin'
                                )}
                            />
                        </Button>
                    )}
                </div>
            </div>

            <div className="px-3 pb-3 space-y-1 text-xs">
                {configLines.map((line) => (
                    <div key={line.label} className="flex justify-between gap-2">
                        <span className="text-muted-foreground shrink-0">{line.label}</span>
                        <span className="font-mono truncate" title={line.value}>
              {line.value}
            </span>
                    </div>
                ))}
            </div>

            <div className="px-3 pb-3">
                <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={onScan}
                    disabled={connectionState !== 'connected'}
                >
                    <Radar className="h-3.5 w-3.5" />
                    {env.type === 'rtu' ? t('project.scan.rtu') : t('project.scan.tcp')}
                </Button>
            </div>

            <EnvironmentDialog open={envDialogOpen} onOpenChange={setEnvDialogOpen} />
        </div>
    )
}

function parityLetter(parity: 'none' | 'even' | 'odd'): string {
    if (parity === 'even') return 'E'
    if (parity === 'odd') return 'O'
    return 'N'
}