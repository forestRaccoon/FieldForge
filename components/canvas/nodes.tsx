'use client'

import { createContext, memo, useContext } from 'react'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { Loader2 } from 'lucide-react'
import {
    DEVICE_SIZE,
    HOST_H,
    HOST_PORT_W,
    PROTOCOL_COLORS,
    PROTOCOL_INFO,
    describeLink,
    formatDeviceAddress,
    getDeviceWireKind,
    hostWidth,
    type Protocol,
    type ProjectEnvironment,
} from '@core/models'
import type { ConnectionInfo } from '@core/runtime/types'
import { getDeviceEnvironment, useDevice, useDeviceProfile, useProjectStore } from '@lib/stores'
import { useNow } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { DeviceStatusLamp, describeIndicator, getIndicator } from '@components/project/DeviceStatusLamp'
import { CATEGORY_ICONS, PcIcon, UnknownIcon } from './icons'

// =============================================================================
// ОБЩЕЕ
// =============================================================================

export const PROTOCOL_SHORT: Record<Protocol, string> = {
    'modbus-rtu': 'RTU',
    'modbus-tcp': 'TCP',
    canopen: 'CAN',
    'bacnet-ip': 'B/IP',
    'bacnet-mstp': 'MS/TP',
    'ethernet-ip': 'EIP',
}

/** Что открыть по правому клику: узел, порт ПК, провод или пустое место. */
export type MenuTarget =
    | { type: 'pane' }
    | { type: 'host' }
    | { type: 'port'; environmentId: string }
    | { type: 'device'; deviceId: string }
    | { type: 'wire'; wireId: string }

export const CanvasMenuContext = createContext<(e: React.MouseEvent, target: MenuTarget) => void>(() => undefined)

const CONNECTION_DOT: Record<ConnectionInfo['state'], string> = {
    stopped: 'bg-zinc-600',
    connecting: 'bg-amber-400 animate-pulse',
    connected: 'bg-emerald-500',
    error: 'bg-red-500',
}

const handleClass = '!h-3 !w-3 !rounded-full !border-2 !border-zinc-950 transition-transform hover:scale-125'

// =============================================================================
// ПК
// =============================================================================

export const HostNode = memo(function HostNode({ selected }: NodeProps) {
    const { t } = useTranslation()
    const envs = useProjectStore((s) => s.project?.environments ?? NO_ENVS)
    const openMenu = useContext(CanvasMenuContext)

    return (
        <div
            style={{ width: hostWidth(envs.length), height: HOST_H }}
            className={cn(
                'relative flex flex-col rounded-lg border bg-zinc-900/95 text-zinc-100 shadow-lg shadow-black/40',
                selected ? 'border-sky-500/80' : 'border-zinc-700'
            )}
        >
            <div className="flex items-center gap-3 px-4 pt-3">
                <PcIcon className="h-9 w-12 text-sky-300/90" />
                <div className="min-w-0">
                    <div className="text-sm font-semibold">{t('canvas.host')}</div>
                    <div className="truncate text-xs text-zinc-500">{t('canvas.hostHint')}</div>
                </div>
            </div>

            <div className="mt-auto flex gap-0 px-4 pb-2">
                {envs.length === 0 && <div className="pb-3 text-xs italic text-zinc-500">{t('canvas.noProtocols')}</div>}
                {envs.map((env) => (
                    <HostPort key={env.id} env={env} onContextMenu={(e) => openMenu(e, { type: 'port', environmentId: env.id })} />
                ))}
            </div>
        </div>
    )
})

const NO_ENVS: ProjectEnvironment[] = []

function HostPort({ env, onContextMenu }: { env: ProjectEnvironment; onContextMenu: (e: React.MouseEvent) => void }) {
    const { t } = useTranslation()
    const connection = useProjectStore((s) => s.connections[env.id])
    const state = connection?.enabled ? connection.state : connection?.available === false ? 'error' : 'stopped'
    const color = PROTOCOL_COLORS[env.kind]
    const title = [
        PROTOCOL_INFO[env.kind].label,
        describeLink(env.link),
        connection?.available === false ? t('canvas.port.unavailable') : t(`connection.state.${state}`),
        connection?.error ?? '',
    ]
        .filter(Boolean)
        .join('\n')

    return (
        <div
            style={{ width: HOST_PORT_W - 8 }}
            className="relative mr-2 rounded-md border border-zinc-700/80 bg-zinc-950/70 px-2 py-1.5"
            title={title}
            onContextMenu={(e) => {
                e.preventDefault()
                e.stopPropagation()
                onContextMenu(e)
            }}
        >
            <div className="absolute inset-x-0 top-0 h-0.5 rounded-t-md" style={{ background: color }} />
            <div className="flex items-center gap-1.5">
                <span className={cn('h-2 w-2 shrink-0 rounded-full', CONNECTION_DOT[state])} />
                <span className="truncate text-[11px] font-semibold" style={{ color }}>
                    {PROTOCOL_INFO[env.kind].label}
                </span>
                {connection?.scanning && <Loader2 className="h-3 w-3 shrink-0 animate-spin text-zinc-400" />}
            </div>
            <div className="truncate font-mono text-[10px] text-zinc-500">{describeLink(env.link)}</div>
            <Handle
                id={env.id}
                type="source"
                position={Position.Bottom}
                className={handleClass}
                style={{ background: color, bottom: -15 }}
            />
        </div>
    )
}

// =============================================================================
// УСТРОЙСТВО
// =============================================================================

export const DeviceNode = memo(function DeviceNode({ id, selected }: NodeProps) {
    const { t, tp, locale } = useTranslation()
    const device = useDevice(id)
    const profile = useDeviceProfile(id)
    const env = useProjectStore((s) => getDeviceEnvironment(s, id))
    const connected = useProjectStore((s) => (env ? s.connections[env.id]?.enabled ?? false : false))
    const live = useProjectStore((s) => s.devices[id])
    const wired = useProjectStore((s) => (s.project ? getDeviceWireKind(s.project, id) : null))
    const now = useNow(5000)

    if (!device) return null
    const attached = env !== null
    const kind = getIndicator(device, live, connected, attached)
    const stateText = describeIndicator(kind, live, t, tp, now, locale)
    const n = device.protocols.length
    const Icon = profile ? CATEGORY_ICONS[profile.category] : UnknownIcon

    return (
        <div
            style={{ width: DEVICE_SIZE.w, height: DEVICE_SIZE.h }}
            className={cn(
                'relative flex flex-col rounded-lg border bg-zinc-900/95 text-zinc-100 shadow-lg shadow-black/40 transition-[border-color,opacity]',
                selected ? 'border-sky-500/80 ring-1 ring-sky-500/40' : 'border-zinc-700',
                !attached && 'border-dashed bg-zinc-900/70',
                !device.enabled && 'opacity-60'
            )}
        >
            <div className="flex min-h-0 flex-1 gap-3 px-3 pt-3">
                <Icon className={cn('h-14 w-10 shrink-0', attached ? 'text-zinc-300' : 'text-zinc-600')} />
                <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-1">
                        <div className="min-w-0 flex-1 truncate text-sm font-semibold" title={device.name}>
                            {device.name}
                        </div>
                        <DeviceStatusLamp kind={kind} title={stateText} />
                    </div>
                    <div className="truncate text-xs text-zinc-400">
                        {profile ? `${profile.vendor} ${profile.model}` : device.profileRef ?? t('canvas.unknown')}
                    </div>
                    <div className="mt-1 truncate font-mono text-[11px] text-zinc-500">
                        {env && device.address ? formatDeviceAddress(device.address, env) : t('canvas.detached')}
                    </div>
                </div>
            </div>

            <div className="relative h-6">
                {device.protocols.map((p, i) => (
                    <span
                        key={p}
                        className={cn(
                            'absolute bottom-2 -translate-x-1/2 text-[10px] font-semibold tracking-wide',
                            wired && wired !== p && 'opacity-30'
                        )}
                        style={{ color: PROTOCOL_COLORS[p], left: `${((i + 1) / (n + 1)) * 100}%` }}
                    >
                        {PROTOCOL_SHORT[p]}
                    </span>
                ))}
            </div>
            {device.protocols.map((p, i) => (
                <Handle
                    key={p}
                    id={p}
                    type="source"
                    position={Position.Bottom}
                    title={PROTOCOL_INFO[p].label}
                    className={cn(handleClass, wired && wired !== p && 'opacity-30')}
                    style={{ background: PROTOCOL_COLORS[p], left: `${((i + 1) / (n + 1)) * 100}%` }}
                />
            ))}
        </div>
    )
})
