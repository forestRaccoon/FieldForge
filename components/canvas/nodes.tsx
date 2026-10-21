'use client'

import { createContext, memo, useContext, useEffect, useRef, useState } from 'react'
import { Handle, Position, useConnection, type NodeProps } from '@xyflow/react'
import { Link as LinkIcon, Loader2, Plus, Settings2, Unlink } from 'lucide-react'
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
    | { type: 'protocols' }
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
    /** Протокол порта под курсором: совместимые порты подсвечиваются. */
    hoverKind: Protocol | null
    setHoverKind: (kind: Protocol | null) => void
    /** Порт ПК: настройка протокола, подключение линии, выбор нового протокола. */
    configurePort: (environmentId: string) => void
    togglePort: (environmentId: string) => void
    openProtocols: (e: React.MouseEvent) => void
}

export const CanvasContext = createContext<CanvasActions>({
    openMenu: () => undefined,
    editingNote: null,
    setEditingNote: () => undefined,
    saveNote: () => undefined,
    openDrift: () => undefined,
    hoverKind: null,
    setHoverKind: () => undefined,
    configurePort: () => undefined,
    togglePort: () => undefined,
    openProtocols: () => undefined,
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

/**
 * Протокол провода, который тянут (или порта под курсором). Ручки ПК названы id протокола ПК, ручки устройства — протоколом.
 * dragging — провод уже тянут: тогда гаснут и устройства без этого протокола.
 */
function useActiveKind(): { kind: Protocol | null; dragging: boolean } {
    const { hoverKind } = useContext(CanvasContext)
    const from = useConnection((c) => (c.inProgress ? c.fromHandle.id ?? null : null))
    const envKind = useProjectStore((s) => (from ? s.project?.environments.find((e) => e.id === from)?.kind ?? null : null))
    if (!from) return { kind: hoverKind, dragging: false }
    return { kind: envKind ?? (from as Protocol), dragging: true }
}

/** Совместимый порт — в светлой рамке, несовместимый — приглушён. */
function portHighlight(kind: Protocol, active: Protocol | null): string | false {
    if (!active) return false
    return active === kind ? '!ring-2 !ring-white/80' : 'opacity-25'
}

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
    const { openMenu, openProtocols } = useContext(CanvasContext)

    return (
        <div
            style={{ width: hostWidth(envs.length), height: HOST_H }}
            className={cn(nodeClass, selected ? 'border-primary/60' : 'border-muted-foreground/25')}
        >
            <div className="flex items-center gap-3 px-4 pt-3">
                <PcIcon className="h-9 w-12 text-sky-300/90" />
                <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold">{t('canvas.host')}</div>
                    <div className="truncate text-xs text-muted-foreground">
                        {envs.length > 0 ? t('canvas.hostHint') : t('canvas.noProtocolsHint')}
                    </div>
                </div>
                {envs.length > 0 && (
                    <button
                        type="button"
                        onClick={openProtocols}
                        title={t('canvas.addProtocol')}
                        className="nodrag nokey flex shrink-0 items-center gap-1 rounded-md border border-dashed border-muted-foreground/40 px-2 py-1 text-[11px] text-muted-foreground hover:border-primary/60 hover:text-foreground"
                    >
                        <Plus className="h-3 w-3" />
                        {t('canvas.protocol')}
                    </button>
                )}
            </div>

            <div className="mt-auto flex gap-0 px-4 pb-4">
                {envs.length === 0 && (
                    <button
                        type="button"
                        onClick={openProtocols}
                        className="nodrag nokey flex w-full items-center justify-center gap-2 rounded-md border-2 border-dashed border-primary/40 bg-primary/5 py-3 text-sm font-medium text-primary hover:border-primary/70 hover:bg-primary/10"
                    >
                        <Plus className="h-4 w-4" />
                        {t('canvas.addProtocol')}
                    </button>
                )}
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
    const { configurePort, togglePort, setHoverKind } = useContext(CanvasContext)
    const { kind: active } = useActiveKind()
    const connection = useProjectStore((s) => s.connections[env.id])
    const state = connection?.enabled ? connection.state : connection?.available === false ? 'error' : 'stopped'
    const color = PROTOCOL_COLORS[env.kind]
    const label = PROTOCOL_INFO[env.kind].label
    const title = [
        label,
        describeLink(env.link),
        connection?.available === false ? t('canvas.port.unavailable') : t(`connection.state.${state}`),
        connection?.error ?? '',
        t('canvas.port.configureHint'),
    ]
        .filter(Boolean)
        .join('\n')

    return (
        // Щелчок по карточке — настройка протокола; кнопка справа — подключить или отключить линию
        <div
            style={{ width: HOST_PORT_W - 8 }}
            className="group relative mr-2 cursor-pointer rounded-md border border-border bg-background/60 px-2 pb-2.5 pt-1.5 transition-colors hover:border-muted-foreground/60 hover:bg-accent/40"
            title={title}
            onClick={(e) => {
                // Щелчок по ручке — начало провода (щелчок, затем второй порт), а не настройка; свой onClick у Handle заменил бы это
                if (!(e.target as HTMLElement).closest('.react-flow__handle')) configurePort(env.id)
            }}
            onContextMenu={(e) => {
                e.preventDefault()
                e.stopPropagation()
                onContextMenu(e)
            }}
        >
            <div className="absolute inset-x-0 top-0 h-0.5 rounded-t-md" style={{ background: color }} />
            <div className="flex items-center gap-1.5">
                <span className={cn('h-2 w-2 shrink-0 rounded-full', CONNECTION_DOT[state])} />
                <span className="min-w-0 flex-1 truncate text-[11px] font-semibold" style={{ color }}>
                    {label}
                </span>
                {connection?.scanning && <Loader2 className="h-3 w-3 shrink-0 animate-spin text-muted-foreground" />}
                <button
                    type="button"
                    disabled={connection?.available === false}
                    title={connection?.enabled ? t('connection.disconnectShort') : t('connection.connectShort')}
                    aria-label={connection?.enabled ? t('connection.disconnectShort') : t('connection.connectShort')}
                    onClick={(e) => {
                        e.stopPropagation()
                        togglePort(env.id)
                    }}
                    className="nodrag nokey -my-0.5 shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
                >
                    {connection?.enabled ? <Unlink className="h-3 w-3" /> : <LinkIcon className="h-3 w-3" />}
                </button>
            </div>
            <div className="flex items-center gap-1">
                <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-muted-foreground">{describeLink(env.link)}</span>
                <Settings2 className="h-3 w-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
            </div>
            <Handle
                id={env.id}
                type="source"
                position={Position.Bottom}
                title={t('canvas.handle.host', { protocol: label })}
                className={cn(portClass, portHighlight(env.kind, active))}
                style={{ background: color, bottom: -19 }}
                onMouseEnter={() => setHoverKind(env.kind)}
                onMouseLeave={() => setHoverKind(null)}
            >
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
    const { openDrift, setHoverKind } = useContext(CanvasContext)
    const { kind: active, dragging } = useActiveKind()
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
                !device.enabled && 'opacity-60',
                // Провод тянут по протоколу, которого у устройства нет, — оно гаснет
                dragging && active && !device.protocols.includes(active) && 'opacity-30'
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
                    title={t(attached ? 'canvas.handle.deviceAttached' : 'canvas.handle.device', { protocol: PROTOCOL_INFO[p].label })}
                    className={cn(portClass, wired && wired !== p ? 'opacity-35' : portHighlight(p, active))}
                    style={{ background: PROTOCOL_COLORS[p], left: `${((i + 1) / (n + 1)) * 100}%` }}
                    onMouseEnter={() => setHoverKind(p)}
                    onMouseLeave={() => setHoverKind(null)}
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
