'use client'

import { createContext, memo, useContext, useEffect, useRef, useState } from 'react'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { Loader2 } from 'lucide-react'
import {
    DEVICE_SIZE,
    HOST_H,
    HOST_PORT_W,
    PROTOCOL_COLORS,
    PROTOCOL_INFO,
    NOTE_WIDTH,
    describeLink,
    formatDeviceAddress,
    getDeviceWireKind,
    hostWidth,
    type Protocol,
    type ProjectEnvironment,
} from '@core/models'
import type { ConnectionInfo } from '@core/runtime/types'
import { getDeviceEnvironment, useDevice, useDeviceProfile, useDriftCount, useProjectStore } from '@lib/stores'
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
    | { type: 'note'; noteId: string }

export interface CanvasActions {
    openMenu: (e: React.MouseEvent, target: MenuTarget) => void
    /** Комментарий в режиме редактирования (только что добавленный или по двойному клику). */
    editingNote: string | null
    setEditingNote: (id: string | null) => void
    saveNote: (id: string, text: string) => void
    /** Сверка с проектом (значок расхождений на устройстве). */
    openDrift: (deviceId: string) => void
}

export const CanvasContext = createContext<CanvasActions>({
    openMenu: () => undefined,
    editingNote: null,
    setEditingNote: () => undefined,
    saveNote: () => undefined,
    openDrift: () => undefined,
})

const CONNECTION_DOT: Record<ConnectionInfo['state'], string> = {
    stopped: 'bg-muted-foreground/40',
    connecting: 'bg-status-warning animate-pulse',
    connected: 'bg-status-online',
    error: 'bg-status-error',
}

/** Порт — крупная «таблетка» с подписью протокола: за неё удобно тянуть провод. */
const portClass =
    '!flex !h-5 !w-auto !min-w-11 !items-center !justify-center !rounded-full !border-2 !border-card !px-2 ' +
    '!text-[10px] !font-semibold !leading-none !text-white cursor-crosshair shadow-md shadow-black/40 ' +
    'transition-[box-shadow,opacity] hover:!ring-2 hover:!ring-white/50'

// nokey: с зажатым Shift нажатие на узел двигает его, а не начинает выделение рамкой (React Flow
// перехватывает нажатие при клавише выделения везде, кроме .nokey). Класс на содержимом, а не на обёртке
// узла: на обёртке он отключил бы и клавиши, пока узел в фокусе.
const nodeClass = 'nokey relative flex flex-col rounded-lg border bg-card text-card-foreground shadow-lg shadow-black/30'

// =============================================================================
// ПК
// =============================================================================

export const HostNode = memo(function HostNode({ selected }: NodeProps) {
    const { t } = useTranslation()
    const envs = useProjectStore((s) => s.project?.environments ?? NO_ENVS)
    const { openMenu } = useContext(CanvasContext)

    return (
        <div
            style={{ width: hostWidth(envs.length), height: HOST_H }}
            className={cn(nodeClass, selected ? 'border-primary/60' : 'border-muted-foreground/25')}
        >
            <div className="flex items-center gap-3 px-4 pt-3">
                <PcIcon className="h-9 w-12 text-sky-300/90" />
                <div className="min-w-0">
                    <div className="text-sm font-semibold">{t('canvas.host')}</div>
                    <div className="truncate text-xs text-muted-foreground">{t('canvas.hostHint')}</div>
                </div>
            </div>

            <div className="mt-auto flex gap-0 px-4 pb-4">
                {envs.length === 0 && <div className="pb-1 text-xs italic text-muted-foreground">{t('canvas.noProtocols')}</div>}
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
            className="relative mr-2 rounded-md border border-border bg-background/60 px-2 pb-2.5 pt-1.5"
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
                {connection?.scanning && <Loader2 className="h-3 w-3 shrink-0 animate-spin text-muted-foreground" />}
            </div>
            <div className="truncate font-mono text-[10px] text-muted-foreground">{describeLink(env.link)}</div>
            <Handle id={env.id} type="source" position={Position.Bottom} className={portClass} style={{ background: color, bottom: -19 }}>
                {PROTOCOL_SHORT[env.kind]}
            </Handle>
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
    const drift = useDriftCount(id)
    const { openDrift } = useContext(CanvasContext)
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
                nodeClass,
                'transition-[border-color,opacity]',
                selected ? 'border-primary/60 ring-1 ring-primary/25' : 'border-muted-foreground/25',
                !attached && 'border-dashed bg-card/70',
                !device.enabled && 'opacity-60'
            )}
        >
            <div className="flex min-h-0 flex-1 gap-3 px-3 pt-3">
                <Icon className={cn('h-14 w-10 shrink-0', attached ? 'text-foreground/80' : 'text-muted-foreground/50')} />
                <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-1">
                        <div className="min-w-0 flex-1 truncate text-sm font-semibold" title={device.name}>
                            {device.name}
                        </div>
                        <DeviceStatusLamp kind={kind} title={stateText} />
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                        {profile ? `${profile.vendor} ${profile.model}` : device.profileRef ?? t('canvas.unknown')}
                    </div>
                    <div className="mt-1 truncate font-mono text-[11px] text-muted-foreground/80">
                        {env && device.address ? formatDeviceAddress(device.address, env) : t('canvas.detached')}
                    </div>
                </div>
            </div>

            <div className="flex h-5 items-start justify-end px-2">
                {drift > 0 && (
                    <button
                        type="button"
                        onClick={() => openDrift(id)}
                        title={t('drift.badge', { count: drift })}
                        aria-label={t('drift.badge', { count: drift })}
                        className="nodrag nokey flex items-center gap-0.5 rounded border border-status-warning/50 bg-status-warning/15 px-1 font-mono text-[10px] leading-4 text-status-warning hover:bg-status-warning/25"
                    >
                        ≠ {drift}
                    </button>
                )}
            </div>
            {device.protocols.map((p, i) => (
                <Handle
                    key={p}
                    id={p}
                    type="source"
                    position={Position.Bottom}
                    title={PROTOCOL_INFO[p].label}
                    className={cn(portClass, wired && wired !== p && 'opacity-35')}
                    style={{ background: PROTOCOL_COLORS[p], left: `${((i + 1) / (n + 1)) * 100}%` }}
                >
                    {PROTOCOL_SHORT[p]}
                </Handle>
            ))}
        </div>
    )
})

// =============================================================================
// КОММЕНТАРИЙ
// =============================================================================

export const NoteNode = memo(function NoteNode({ id, selected }: NodeProps) {
    const { t } = useTranslation()
    const text = useProjectStore((s) => s.project?.canvas.notes.find((n) => n.id === id)?.text ?? '')
    const { editingNote, setEditingNote, saveNote } = useContext(CanvasContext)
    const editing = editingNote === id
    const [draft, setDraft] = useState(text)
    const ref = useRef<HTMLTextAreaElement>(null)

    useEffect(() => {
        if (!editing) return
        setDraft(text)
        ref.current?.focus()
        ref.current?.select()
        // Черновик берётся из проекта только при входе в редактирование
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [editing])

    function finish(commit: boolean) {
        setEditingNote(null)
        if (commit && draft !== text) saveNote(id, draft)
        else if (!text.trim()) saveNote(id, '')
    }

    return (
        <div
            style={{ width: NOTE_WIDTH }}
            className={cn(
                'nokey rounded-md border border-l-4 bg-card/90 px-3 py-2 text-sm text-card-foreground shadow-md shadow-black/30',
                selected || editing ? 'border-status-warning/70' : 'border-status-warning/30'
            )}
        >
            {editing ? (
                <textarea
                    ref={ref}
                    value={draft}
                    maxLength={2000}
                    rows={Math.max(3, draft.split('\n').length)}
                    placeholder={t('canvas.note.placeholder')}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => finish(true)}
                    onKeyDown={(e) => {
                        e.stopPropagation()
                        if (e.key === 'Escape') finish(false)
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) finish(true)
                    }}
                    className="nodrag nowheel w-full resize-none bg-transparent outline-none placeholder:text-muted-foreground"
                />
            ) : (
                <div className={cn('whitespace-pre-wrap break-words', !text && 'italic text-muted-foreground')}>
                    {text || t('canvas.note.placeholder')}
                </div>
            )}
        </div>
    )
})
