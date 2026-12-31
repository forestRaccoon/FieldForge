'use client'

import { createContext, memo, useContext, useEffect, useRef, useState } from 'react'
import { Handle, Position, useConnection, type NodeProps } from '@xyflow/react'
import { Check, Link as LinkIcon, Loader2, Lock, OctagonAlert, PencilLine, Plus, Settings2, Unlink, X } from 'lucide-react'
import {
    DEVICE_SIZE,
    HOST_H,
    HOST_PORT_W,
    PROTOCOL_COLORS,
    PROTOCOL_INFO,
    PROTOCOL_INK,
    NOTE_WIDTH,
    describeLink,
    formatDeviceAddress,
    getDeviceWireKind,
    hostWidth,
    type Protocol,
    type ProjectEnvironment,
} from '@core/models'
import type { ConnectionInfo } from '@core/runtime/types'
import { getDeviceEnvironment, isLineUp, useDevice, useDeviceProfile, useDriftCount, useProjectStore } from '@lib/stores'
import { useNow } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { DeviceStatusLamp, describeIndicator, getIndicator, useFaultText } from '@components/project/DeviceStatusLamp'
import { openConfigure, openDeviceDialog } from '@components/project/DeviceDialogs'
import { CATEGORY_ICONS, PcIcon, UnknownIcon } from './icons'
import { getCardRows, type CardTone } from './card-values'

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
    hoverKind: null,
    setHoverKind: () => undefined,
    configurePort: () => undefined,
    togglePort: () => undefined,
    openProtocols: () => undefined,
})

const CONNECTION_DOT: Record<ConnectionInfo['state'], string> = {
    stopped: 'bg-status-disabled',
    connecting: 'bg-status-warning animate-pulse',
    connected: 'bg-status-online',
    error: 'bg-status-error',
}

/** Порт — крупная «таблетка» с подписью протокола: за неё удобно тянуть провод. */
const portClass =
    '!flex !h-5 !w-auto !min-w-11 !items-center !justify-center !rounded-full !border-2 !border-card !px-2 ' +
    '!text-[10px] !font-semibold !leading-none cursor-crosshair ' +
    'transition-[box-shadow,opacity] hover:!ring-2 hover:!ring-foreground/40'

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
    return active === kind ? '!ring-2 !ring-foreground/70' : 'opacity-25'
}

// nokey: с зажатым Shift нажатие на узел двигает его, а не начинает выделение рамкой (React Flow
// перехватывает нажатие при клавише выделения везде, кроме .nokey). Класс на содержимом, а не на обёртке
// узла: на обёртке он отключил бы и клавиши, пока узел в фокусе.
const nodeClass = 'nokey relative flex flex-col rounded-md border bg-card text-card-foreground'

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
            className={cn(nodeClass, selected ? 'border-primary ring-2 ring-primary/25' : 'border-foreground/20')}
        >
            <div className="flex items-center gap-3 px-4 pt-3">
                <PcIcon className="h-9 w-12 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold">{t('canvas.host')}</div>
                    {/* С портами подсказка не нужна: у порта своя подпись и шестерёнка при наведении */}
                    {envs.length === 0 && <div className="text-xs text-muted-foreground">{t('canvas.noProtocolsHint')}</div>}
                </div>
                {envs.length > 0 && (
                    <button
                        type="button"
                        onClick={openProtocols}
                        title={t('canvas.addProtocol')}
                        className="nodrag nokey flex shrink-0 items-center gap-1 rounded-md border border-dashed border-muted-foreground/50 px-2 py-1 text-2xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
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
    // Ждёт порт у другого проекта — «подключение…»: подключится сама, как только порт освободят
    const busy = connection?.enabled ? connection.busy : null
    const state = busy ? 'connecting' : connection?.enabled ? connection.state : connection?.available === false ? 'error' : 'stopped'
    const color = PROTOCOL_COLORS[env.kind]
    const label = PROTOCOL_INFO[env.kind].label
    const holder = busy ?? connection?.takenBy
    const title = [
        label,
        describeLink(env.link),
        connection?.available === false ? t('canvas.port.unavailable') : t(`connection.state.${state}`),
        busy ? t('connection.busy', { link: describeLink(env.link), name: busy.projectName }) : '',
        !busy && holder ? t('connection.takenBy', { name: holder.projectName }) : '',
        connection?.error ?? '',
        t('canvas.port.configureHint'),
    ]
        .filter(Boolean)
        .join('\n')

    return (
        // Щелчок по карточке — настройка протокола; кнопка справа — подключить или отключить линию
        <div
            style={{ width: HOST_PORT_W - 8 }}
            className="group relative mr-2 cursor-pointer overflow-visible rounded-md border bg-background px-2 pb-2.5 pt-2 transition-colors hover:border-muted-foreground/60"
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
            <div className="absolute inset-x-0 top-0 h-1 rounded-t-md" style={{ background: color }} />
            <div className="flex items-center gap-1.5">
                <span className={cn('h-2 w-2 shrink-0 rounded-full', CONNECTION_DOT[state])} />
                <span className="min-w-0 flex-1 truncate text-xs font-semibold">{label}</span>
                {connection?.scanning && <Loader2 className="h-3 w-3 shrink-0 animate-spin text-muted-foreground" />}
                {holder && <Lock className={cn('h-3 w-3 shrink-0', busy ? 'text-muted-foreground' : 'text-status-warning')} />}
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
                <span className="min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground">{describeLink(env.link)}</span>
                <Settings2 className="h-3 w-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
            </div>
            <Handle
                id={env.id}
                type="source"
                position={Position.Bottom}
                title={t('canvas.handle.host', { protocol: label })}
                className={cn(portClass, portHighlight(env.kind, active))}
                style={{ background: color, color: PROTOCOL_INK[env.kind], bottom: -19 }}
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
    const connected = useProjectStore((s) => (env ? isLineUp(s.connections[env.id]) : false))
    const live = useProjectStore((s) => s.devices[id])
    // Строкой: карточка не перерисовывается от каждого события счётчиков, только когда меняется текст
    const quality = useProjectStore((s) => {
        const st = env ? s.diagnostics[env.id]?.[id] : undefined
        if (!st || st.recent.total === 0) return ''
        return `${Math.round(((st.recent.total - st.recent.failed) / st.recent.total) * 100)}|${st.avgMs ?? '—'}`
    })
    const values = useProjectStore((s) => s.values[id])
    const edits = useProjectStore((s) => s.edits[id])
    const wired = useProjectStore((s) => (s.project ? getDeviceWireKind(s.project, id) : null))
    const drift = useDriftCount(id)
    const { setHoverKind } = useContext(CanvasContext)
    const { kind: active, dragging } = useActiveKind()
    const now = useNow(5000)
    const faultText = useFaultText(id, locale)

    if (!device) return null
    const attached = env !== null
    const kind = getIndicator(device, live, connected, attached)
    const [answered, ms] = quality.split('|')
    const stateText =
        describeIndicator(kind, live, t, tp, now, locale, faultText) +
        (quality && connected ? `\n${t('diag.card', { percent: answered, ms })}` : '')
    const fault = kind === 'fault'
    const writing = live?.writing ?? null
    // Итог записи виден несколько секунд после неё (часы карточки идут раз в 5 с)
    const lastWrite = live?.lastWrite && !writing && now - Date.parse(live.lastWrite.at) < WRITE_RESULT_MS ? live.lastWrite : null
    const n = device.protocols.length
    const Icon = profile ? CATEGORY_ICONS[profile.category] : UnknownIcon
    // Модель — второй строкой, если её нет в имени («ПЧ насоса 1» — модель нужна, «STV900 №2» — уже видна)
    const model = profile ? profile.model : device.profileRef ?? t('canvas.unknown')
    const showModel = !device.name.toLowerCase().includes(model.toLowerCase())
    const unwritten = Object.keys(edits ?? {}).length
    const rows = profile ? getCardRows(profile, device, values, edits, connected && live?.link === 'online', locale) : []
    // Авария — первой строкой вместо третьего избранного
    const shownRows = fault ? rows.slice(0, CARD_ROWS_WITH_FAULT) : rows

    return (
        <div
            style={{ width: DEVICE_SIZE.w, height: DEVICE_SIZE.h }}
            className={cn(
                nodeClass,
                'group/node overflow-visible transition-[border-color,opacity]',
                selected ? 'border-primary ring-2 ring-primary/25' : fault ? 'border-status-error ring-2 ring-status-error/20' : 'border-foreground/20',
                !attached && 'border-dashed',
                !device.enabled && 'opacity-60',
                // Провод тянут по протоколу, которого у устройства нет, — оно гаснет
                dragging && active && !device.protocols.includes(active) && 'opacity-30'
            )}
        >
            {/* Полоса цвета линии: к какому порту ПК относится устройство */}
            {env && <div className="absolute inset-y-0 left-0 w-1 rounded-l-md" style={{ background: PROTOCOL_COLORS[env.kind] }} />}
            <div className="flex min-h-0 flex-1 flex-col pl-3.5 pr-2.5 pt-2.5">
                <div className="flex gap-2.5">
                    <Icon className={cn('h-12 w-9 shrink-0', attached ? 'text-foreground/75' : 'text-muted-foreground/60')} />
                    <div className="min-w-0 flex-1">
                        <div className="flex items-start gap-1">
                            <div className="min-w-0 flex-1 truncate text-sm font-semibold leading-5" title={device.name}>
                                {device.name}
                            </div>
                            <DeviceStatusLamp kind={kind} title={stateText} className="mt-0.5" />
                        </div>
                        {showModel && <div className="truncate text-xs text-muted-foreground">{model}</div>}
                        {/* Адрес и значки «не записано» / «расходится» — одной строкой: ниже место под избранное */}
                        <div className="flex items-center gap-1">
                            <span className={cn('min-w-0 flex-1 truncate text-2xs text-muted-foreground', env && device.address && 'font-mono')}>
                                {env && device.address ? formatDeviceAddress(device.address, env) : t('canvas.detached')}
                            </span>
                            {lastWrite && <WriteResult result={lastWrite} />}
                            <DeviceBadges id={id} unwritten={unwritten} drift={drift} />
                        </div>
                    </div>
                </div>
                {(fault || shownRows.length > 0) && (
                    <div className="mt-1">
                        {fault && (
                            <div
                                title={stateText}
                                className="mb-px flex items-center gap-1 rounded-[4px] bg-status-error/15 px-1 text-2xs font-medium leading-[14px] text-status-error"
                            >
                                <OctagonAlert className="h-2.5 w-2.5 shrink-0" />
                                <span className="truncate">{faultText ?? t('canvas.card.fault')}</span>
                            </div>
                        )}
                        {shownRows.map((r) => (
                            <div
                                key={r.key}
                                title={`${r.name} — ${r.text}${r.tone === 'none' ? '' : ` (${t(`canvas.card.${r.tone}`)})`}`}
                                className="flex items-baseline gap-2 text-2xs leading-[14px]"
                            >
                                <span className="min-w-0 flex-1 truncate text-muted-foreground">{r.label}</span>
                                <span className={cn('max-w-[55%] shrink-0 truncate', r.mono && 'font-mono', CARD_TONE[r.tone])}>{r.text}</span>
                            </div>
                        ))}
                    </div>
                )}
            </div>
            {/* Запись пачкой: полоса прогресса по нижнему краю карточки */}
            {writing && (
                <div
                    role="progressbar"
                    aria-label={t('canvas.write.progress', { done: writing.done, total: writing.total })}
                    aria-valuemin={0}
                    aria-valuemax={writing.total}
                    aria-valuenow={writing.done}
                    title={t('canvas.write.progress', { done: writing.done, total: writing.total })}
                    className="absolute inset-x-0 bottom-0 h-[3px] overflow-hidden rounded-b-md bg-primary/15"
                >
                    <div
                        className="h-full bg-primary transition-[width] duration-200"
                        style={{ width: `${Math.max(4, (writing.done / Math.max(1, writing.total)) * 100)}%` }}
                    />
                </div>
            )}
            {device.protocols.map((p, i) => {
                // Порт, которым устройство не подключено, — только при наведении на карточку: на схеме видна линия, а не возможности
                const hidden = wired !== null && wired !== p
                return (
                    <Handle
                        key={p}
                        id={p}
                        type="source"
                        position={Position.Bottom}
                        title={t(attached ? 'canvas.handle.deviceAttached' : 'canvas.handle.device', { protocol: PROTOCOL_INFO[p].label })}
                        className={cn(
                            portClass,
                            hidden
                                ? '!pointer-events-none opacity-0 group-hover/node:!pointer-events-auto group-hover/node:opacity-35'
                                : portHighlight(p, active)
                        )}
                        style={{ background: PROTOCOL_COLORS[p], color: PROTOCOL_INK[p], left: `${((i + 1) / (n + 1)) * 100}%` }}
                        onMouseEnter={() => setHoverKind(p)}
                        onMouseLeave={() => setHoverKind(null)}
                    >
                        {PROTOCOL_SHORT[p]}
                    </Handle>
                )
            })}
        </div>
    )
})

const WRITE_RESULT_MS = 8000
const CARD_ROWS_WITH_FAULT = 2

/** Итог последней записи: галочка с числом записанных или крестик с числом ошибок. */
function WriteResult({ result }: { result: { ok: number; failed: number } }) {
    const { t } = useTranslation()
    const failed = result.failed > 0
    const label = failed ? t('canvas.write.failed', { count: result.failed }) : t('canvas.write.ok', { count: result.ok })
    return (
        <span
            role="status"
            title={label}
            aria-label={label}
            className={cn(
                'flex shrink-0 items-center gap-0.5 rounded-[4px] border px-1 font-mono text-2xs leading-[14px] animate-in fade-in',
                failed ? 'border-status-error/50 bg-status-error/15 text-status-error' : 'border-status-online/50 bg-status-online/15 text-status-online'
            )}
        >
            {failed ? <X className="h-2.5 w-2.5" /> : <Check className="h-2.5 w-2.5" />}
            {failed ? result.failed : result.ok}
        </span>
    )
}

const CARD_TONE: Record<CardTone, string> = {
    edit: 'text-status-warning',
    live: 'text-foreground',
    project: 'text-foreground',
    default: 'text-muted-foreground',
    none: 'text-muted-foreground',
}

/** Значки карточки: незаписанные правки (открыть их) и расхождение с устройством (сверка). */
function DeviceBadges({ id, unwritten, drift }: { id: string; unwritten: number; drift: number }) {
    const { t } = useTranslation()
    return (
        <>
            {unwritten > 0 && (
                <button
                    type="button"
                    onClick={() => openConfigure(id, { edited: true })}
                    title={t('canvas.unwritten', { count: unwritten })}
                    aria-label={t('canvas.unwritten', { count: unwritten })}
                    className={BADGE}
                >
                    <PencilLine className="h-2.5 w-2.5" />
                    {unwritten}
                </button>
            )}
            {drift > 0 && (
                <button
                    type="button"
                    onClick={() => openDeviceDialog({ type: 'drift', deviceId: id })}
                    title={t('drift.badge', { count: drift })}
                    aria-label={t('drift.badge', { count: drift })}
                    className={BADGE}
                >
                    ≠ {drift}
                </button>
            )}
        </>
    )
}

const BADGE =
    'nodrag nokey flex shrink-0 items-center gap-0.5 rounded-[4px] border border-status-warning/50 bg-status-warning/15 px-1 ' +
    'font-mono text-2xs leading-[14px] text-status-warning transition-colors hover:bg-status-warning/25'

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
        // Комментарий — пометка на чертеже: нейтральный, цвет на схеме оставлен линиям и лампам
        <div
            style={{ width: NOTE_WIDTH }}
            className={cn(
                'nokey rounded-md border border-l-[3px] bg-card/95 px-3 py-2 text-sm text-card-foreground',
                selected || editing ? 'border-primary border-l-primary ring-2 ring-primary/25' : 'border-foreground/15 border-l-muted-foreground/60'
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
                <div className={cn('whitespace-pre-wrap break-words', !text && 'text-muted-foreground')}>
                    {text || t('canvas.note.placeholder')}
                </div>
            )}
        </div>
    )
})
