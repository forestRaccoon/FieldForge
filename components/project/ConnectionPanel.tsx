'use client'

import { Link as LinkIcon, Loader2, Plug, Radar, Settings2, Unlink } from 'lucide-react'
import { PROTOCOL_INFO, describeLink } from '@core/models'
import type { ConnectionInfo } from '@core/runtime/types'
import { useEnvironment, useProjectStore } from '@lib/stores'
import { useProjectCommands } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'

type ViewState = ConnectionInfo['state']

const STATE_COLOR: Record<ViewState, string> = {
    stopped: 'text-muted-foreground',
    connecting: 'text-status-warning animate-pulse',
    connected: 'text-status-online',
    error: 'text-status-error',
}

interface ConnectionPanelProps {
    onSettings: () => void
    onScan: () => void
}

export function ConnectionPanel({ onSettings, onScan }: ConnectionPanelProps) {
    const { t } = useTranslation()
    const env = useEnvironment()
    const connection = useProjectStore((s) => s.connection)
    const scanning = useProjectStore((s) => s.scanning)
    const ready = useProjectStore((s) => s.loadState === 'ready')
    const { toggleConnection, switching } = useProjectCommands()

    if (!env) return null

    const enabled = connection?.enabled ?? false
    const state: ViewState = enabled && connection ? connection.state : 'stopped'
    const endpoints = connection?.endpoints ?? []
    const okEndpoints = endpoints.filter((e) => e.state === 'connected').length
    const linkText = describeLink(env.link)

    return (
        <div className="border-b px-3 py-3">
            <div className="flex items-center gap-2">
                <Plug className={cn('h-4 w-4 shrink-0', STATE_COLOR[state])} />
                <span className="text-sm font-medium">{t('env.title')}</span>
                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    {PROTOCOL_INFO[env.kind].label}
                </span>
                <Button
                    variant="ghost"
                    size="icon"
                    className="ml-auto h-7 w-7"
                    onClick={onSettings}
                    title={t('connection.settings')}
                    disabled={!ready}
                >
                    <Settings2 className="h-4 w-4" />
                </Button>
            </div>

            <div className="mt-1.5 truncate font-mono text-xs" title={linkText}>
                {linkText}
            </div>

            <div className={cn('mt-1 text-xs', STATE_COLOR[state].replace('animate-pulse', ''))}>
                {t(`connection.state.${state}`)}
                {enabled && endpoints.length > 0 && (
                    <span className="ml-1 text-muted-foreground">
                        · {t('connection.endpoints', { ok: okEndpoints, total: endpoints.length })}
                    </span>
                )}
            </div>
            {enabled && connection?.error && (
                <div className="mt-0.5 line-clamp-2 text-xs text-status-error" title={connection.error}>
                    {connection.error}
                </div>
            )}
            {!enabled && <div className="mt-0.5 text-xs text-muted-foreground">{t('connection.offHint')}</div>}
            {scanning && (
                <div className="mt-1 flex items-center gap-1 text-xs text-primary">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    {t('env.scanning')}
                </div>
            )}

            <div className="mt-3 flex gap-2">
                <Button
                    size="sm"
                    variant={enabled ? 'outline' : 'default'}
                    className="flex-1"
                    onClick={() => void toggleConnection()}
                    disabled={switching || !ready}
                    title={enabled ? t('connection.disconnect') : t('connection.connect')}
                >
                    {switching ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : enabled ? (
                        <Unlink className="h-3.5 w-3.5" />
                    ) : (
                        <LinkIcon className="h-3.5 w-3.5" />
                    )}
                    {enabled ? t('connection.disconnectShort') : t('connection.connectShort')}
                </Button>
                <Button
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    onClick={onScan}
                    disabled={!enabled || scanning || !ready}
                    title={enabled ? t('tree.scan') : t('tree.scanDisabled')}
                >
                    <Radar className="h-3.5 w-3.5" />
                    {t('tree.scan')}
                </Button>
            </div>
        </div>
    )
}