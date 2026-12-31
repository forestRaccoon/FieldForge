'use client'

import '@xyflow/react/dist/style.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
    Background,
    BackgroundVariant,
    ConnectionMode,
    MiniMap,
    ReactFlow,
    ReactFlowProvider,
    ViewportPortal,
    applyNodeChanges,
    type FinalConnectionState,
    type OnConnectStartParams,
    useReactFlow,
    type Connection,
    type Edge,
    type Node,
    type NodeChange,
} from '@xyflow/react'
import {
    Activity,
    Binary,
    BookmarkPlus,
    Cable,
    ClipboardCopy,
    ClipboardPaste,
    Copy,
    CopyPlus,
    FileInput,
    GitCompareArrows,
    LayoutGrid,
    Layers,
    Link as LinkIcon,
    Lock,
    Maximize,
    PackageSearch,
    PencilLine,
    Plus,
    Radar,
    Rocket,
    ScanSearch,
    Settings2,
    SlidersHorizontal,
    StickyNote,
    Trash2,
    Unlink,
    Unplug,
} from 'lucide-react'
import { toast } from 'sonner'
import {
    DEVICE_CATEGORIES,
    DEVICE_SIZE,
    GRID,
    HOST_NODE_ID,
    NOTE_WIDTH,
    PROTOCOLS,
    PROTOCOL_COLORS,
    PROTOCOL_INFO,
    ProjectSchema,
    arrangeCanvas,
    checkTopology,
    describeLink,
    formatDeviceAddress,
    getDeviceLines,
    getDeviceWireKind,
    getLineBands,
    getWireRoute,
    findFreeSpot,
    getProtocolFamily,
    isFree,
    noteHeight,
    rectsOverlap,
    snap,
    type DeviceCategory,
    type EnvironmentKind,
    type Point,
    type Project,
    type ProjectEnvironment,
    type Protocol,
    type Wire,
} from '@core/models'
import { runtimeApi, systemApi, type ProtocolAvailability } from '@lib/api'
import type { ConnectionInfo, PasteRequest } from '@core/runtime/types'
import { confirmAction, getLines, isDeviceConnected, isLineUp, useProjectStore, useTheme, useUIStore } from '@lib/stores'
import { useDeviceActions, useErrorToast, useProfileCatalog, useProjectCommands } from '@lib/hooks'
import { cn, uuidV4 } from '@lib/utils'
import { useTranslation } from '@/messages'
import { openConfigure, openDeviceDialog } from '@components/project/DeviceDialogs'
import { EnvironmentDialog, type EnvironmentTarget } from '@components/project/EnvironmentDialog'
import { ScanDialog } from '@components/project/ScanDialog'
import { AttachDialog, type AttachRequest } from './AttachDialog'
import { CanvasStatusBar } from './CanvasStatusBar'
import { CommandPalette, lineLabel, type CanvasCommands } from './CommandPalette'
import { CanvasToolbar } from './CanvasToolbar'
import { ContextMenu, type MenuEntry } from './ContextMenu'
import { HotkeysDialog } from './HotkeysDialog'
import { NewDeviceDialog } from './NewDeviceDialog'
import { Palette, type PaletteItem } from './Palette'
import { linkQuality } from '@core/protocols/diagnostics'
import { DiagnosticsDialog } from '@components/project/DiagnosticsDialog'
import { Button } from '@components/ui/button'
import { WireEdge, type WireFlow } from './WireEdge'
import { CATEGORY_ICONS, UnknownIcon } from './icons'
import { CanvasContext, DeviceNode, HostNode, NoteNode, type CanvasActions, type MenuTarget } from './nodes'

const nodeTypes = { host: HostNode, device: DeviceNode, note: NoteNode }
const edgeTypes = { wire: WireEdge }
/** Пункт «без профиля» в окне добавления устройства. */
const NO_PROFILE = ''

interface MenuState {
    x: number
    y: number
    /** Точка схемы под курсором: туда встаёт новое устройство. */
    at: Point
    target: MenuTarget
}

// =============================================================================
// БУФЕР ОБМЕНА СХЕМЫ (общий для вкладок и проектов — localStorage)
// =============================================================================

type ClipDevice = Omit<PasteRequest['devices'] extends (infer D)[] | undefined ? D : never, 'position'> & { position: Point }
interface Clip {
    devices: ClipDevice[]
    wires: { kind: Protocol; a: string; b: string }[]
    notes: { text: string; position: Point }[]
}

const CLIP_KEY = 'fieldforge.canvas.clipboard'

function readClipboard(): Clip | null {
    try {
        const raw = localStorage.getItem(CLIP_KEY)
        return raw ? (JSON.parse(raw) as Clip) : null
    } catch {
        return null
    }
}

function writeClipboard(clip: Clip): void {
    localStorage.setItem(CLIP_KEY, JSON.stringify(clip))
}

/** Устройства — с профилем, протоколами, сохранёнными значениями и заметками; без адреса и проводов к ПК. */
function makeClip(project: Project, ids: Set<string>): Clip | null {
    const devices = project.devices.filter((d) => ids.has(d.id))
    const notes = project.canvas.notes.filter((n) => ids.has(n.id))
    if (devices.length + notes.length === 0) return null
    const copied = new Set(devices.map((d) => d.id))
    return {
        devices: devices.map((d) => ({
            ref: d.id,
            name: d.name,
            profileRef: d.profileRef,
            protocols: d.protocols,
            values: d.values,
            ...(d.overrides ? { overrides: d.overrides } : {}),
            notes: d.notes,
            favorites: d.favorites,
            position: d.position,
        })),
        wires: project.canvas.wires
            .filter((w) => copied.has(w.a) && copied.has(w.b))
            .map((w) => ({ kind: w.kind, a: w.a, b: w.b })),
        notes: notes.map((n) => ({ text: n.text, position: n.position })),
    }
}

// =============================================================================
// ПРОЕКТ → УЗЛЫ И ПРОВОДА
// =============================================================================

function buildNodes(project: Project, selectedId: string | null): Node[] {
    return [
        { id: HOST_NODE_ID, type: 'host', position: project.canvas.host, data: {}, deletable: false },
        ...project.devices.map((d) => ({
            id: d.id,
            type: 'device',
            position: d.position,
            data: {},
            deletable: false,
            selected: d.id === selectedId,
        })),
        ...project.canvas.notes.map((n) => ({ id: n.id, type: 'note', position: n.position, data: {}, deletable: false })),
    ]
}

/**
 * Обмен по проводу: линия подключена — идёт; линия в ошибке или устройство на конце не отвечает — сбой;
 * провод на пути записи — запись.
 */
function wireFlow(
    wire: Wire,
    envId: string | undefined,
    connections: Record<string, ConnectionInfo>,
    offline: Set<string>,
    lossy: Set<string>,
    writing: Map<string, boolean>
): WireFlow {
    const c = envId ? connections[envId] : undefined
    if (!c?.enabled || c.busy || (c.state !== 'connected' && c.state !== 'error')) return 'none'
    if (c.state === 'error' || offline.has(wire.a) || offline.has(wire.b)) return 'fail'
    if (writing.has(wire.id)) return 'write'
    return lossy.has(wire.a) || lossy.has(wire.b) ? 'poor' : 'ok'
}

/** Провода от порта ПК до устройств, в которые идёт запись: id провода → пакеты бегут против направления пути. */
function writeRoutes(project: Project, deviceIds: string[]): Map<string, boolean> {
    const lines = getLines(project)
    const out = new Map<string, boolean>()
    for (const id of deviceIds) {
        const envId = lines.get(id)
        if (envId) for (const step of getWireRoute(project, envId, id)) out.set(step.wireId, step.reverse)
    }
    return out
}

function buildEdges(
    project: Project,
    selectedWire: string | null,
    connections: Record<string, ConnectionInfo>,
    offline: Set<string>,
    lossy: Set<string>,
    writing: Map<string, boolean>
): Edge[] {
    const envIds = new Set(project.environments.map((e) => e.id))
    const lines = getLines(project)
    const end = (id: string, kind: Protocol) =>
        envIds.has(id) ? { node: HOST_NODE_ID, handle: id } : { node: id, handle: kind }

    return project.canvas.wires.map((w) => {
        const a = end(w.a, w.kind)
        const b = end(w.b, w.kind)
        // Провод линии, дотянутой до ПК, — сплошной; оборванная цепочка — пунктир
        const live = [w.a, w.b].some((id) => envIds.has(id) || lines.has(id))
        const selected = w.id === selectedWire
        return {
            id: w.id,
            source: a.node,
            sourceHandle: a.handle,
            target: b.node,
            targetHandle: b.handle,
            type: 'wire',
            data: {
                flow: live
                    ? wireFlow(w, envIds.has(w.a) ? w.a : envIds.has(w.b) ? w.b : lines.get(w.a), connections, offline, lossy, writing)
                    : 'none',
                reverse: writing.get(w.id) ?? false,
            },
            selected,
            interactionWidth: 18,
            style: {
                stroke: PROTOCOL_COLORS[w.kind],
                strokeWidth: selected ? 4 : 2.5,
                strokeDasharray: live ? undefined : '7 5',
                opacity: live ? 1 : 0.65,
                filter: selected ? `drop-shadow(0 0 4px ${PROTOCOL_COLORS[w.kind]})` : undefined,
            },
        }
    })
}


/** Пустая схема: что сделать первым — линия, затем устройства (моделью из каталога или поиском на линии). */
function EmptyCanvasHint({
    lines,
    lineUp,
    onAddLine,
    onScan,
    onAddDevice,
}: {
    lines: ProjectEnvironment[]
    lineUp: (environmentId: string) => boolean
    onAddLine: (e: React.MouseEvent<HTMLButtonElement>) => void
    onScan: (environmentId: string) => void
    onAddDevice: () => void
}) {
    const { t } = useTranslation()
    const scanLine = lines.find((e) => lineUp(e.id)) ?? lines[0]
    return (
        <div className="pointer-events-none absolute inset-x-0 bottom-16 z-10 flex justify-center px-4">
            <div className="pointer-events-auto w-full max-w-md rounded-lg border bg-card p-4 shadow-float">
                <div className="text-sm font-medium">{t('canvas.empty.title')}</div>
                <p className="mt-1 text-xs text-muted-foreground">{t(lines.length === 0 ? 'canvas.empty.noLines' : 'canvas.empty.noDevices')}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                    {lines.length === 0 ? (
                        <Button size="sm" onClick={onAddLine}>
                            <Cable className="h-3.5 w-3.5" />
                            {t('canvas.empty.addLine')}
                        </Button>
                    ) : (
                        <Button
                            size="sm"
                            onClick={() => onScan(scanLine.id)}
                            disabled={!lineUp(scanLine.id)}
                            title={lineUp(scanLine.id) ? lineLabel(scanLine) : t('canvas.empty.scanOff')}
                        >
                            <Radar className="h-3.5 w-3.5" />
                            {t('canvas.empty.scan')}
                        </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={onAddDevice}>
                        <Plus className="h-3.5 w-3.5" />
                        {t('canvas.empty.addDevice')}
                    </Button>
                </div>
            </div>
        </div>
    )
}

function rectOf(n: Node) {
    return { ...n.position, w: n.measured?.width ?? 0, h: n.measured?.height ?? 0 }
}

function isTyping(): boolean {
    const el = document.activeElement
    return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable === true
}

// =============================================================================
// ХОЛСТ
// =============================================================================

export function ProjectCanvas() {
    return (
        <ReactFlowProvider>
            <CanvasInner />
        </ReactFlowProvider>
    )
}

function CanvasInner() {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const flow = useReactFlow()
    const { theme } = useTheme()
    const project = useProjectStore((s) => s.project)!
    const selectedId = useProjectStore((s) => s.selectedDeviceId)
    const connections = useProjectStore((s) => s.connections)
    const minimap = useUIStore((s) => s.minimap)
    const { toggleConnection, setAllConnections, takeOverPort } = useProjectCommands()
    const { identify } = useDeviceActions(null)
    const catalog = useProfileCatalog(true)
    const wrapRef = useRef<HTMLDivElement>(null)

    const [nodes, setNodes] = useState<Node[]>(() => buildNodes(project, selectedId))
    const [selectedWire, setSelectedWire] = useState<string | null>(null)
    const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set())
    /** Узлы, которые выделить после следующего обновления проекта (вставленные). */
    const pendingSelect = useRef<Set<string> | null>(null)
    /** Где курсор на схеме: туда вставляется скопированное по Ctrl+V. */
    const pointer = useRef<Point | null>(null)
    const [hasClip, setHasClip] = useState(false)
    const [menu, setMenu] = useState<MenuState | null>(null)
    const [protocols, setProtocols] = useState<ProtocolAvailability[]>([])
    const dragging = useRef<Set<string>>(new Set())

    const [envTarget, setEnvTarget] = useState<EnvironmentTarget | null>(null)
    const [diagEnv, setDiagEnv] = useState<string | null>(null)
    const [scanEnv, setScanEnv] = useState<string | null>(null)
    const [newDeviceAt, setNewDeviceAt] = useState<Point | null>(null)
    /** Окно «Добавить устройство»: точка схемы, куда оно встанет. */
    const [pickerAt, setPickerAt] = useState<Point | null>(null)
    const [findOpen, setFindOpen] = useState(false)
    const [commandsOpen, setCommandsOpen] = useState(false)
    /** Пробел зажат: курсор «рука», схема тянется мышью. */
    const [hand, setHand] = useState(false)
    const [attach, setAttach] = useState<AttachRequest | null>(null)
    const [editingNote, setEditingNote] = useState<string | null>(null)
    const [hoverKind, setHoverKind] = useState<Protocol | null>(null)
    /** Протокол провода, который сейчас тянут: линия на холсте — его цвета. */
    const [lineKind, setLineKind] = useState<Protocol | null>(null)
    const [hotkeysOpen, setHotkeysOpen] = useState(false)

    // Буфер общий для вкладок и проектов (localStorage) — читается после монтирования
    useEffect(() => setHasClip(readClipboard() !== null), [])

    useEffect(() => {
        systemApi
            .protocols()
            .then((r) => setProtocols(r.protocols))
            .catch(() => setProtocols([]))
    }, [])

    // Новая версия проекта — узлы перестраиваются: выделение сохраняется (или выделяются вставленные),
    // перетаскиваемые узлы остаются под курсором
    useEffect(() => {
        setNodes((prev) => {
            const before = new Map(prev.map((n) => [n.id, n]))
            const select = pendingSelect.current
            pendingSelect.current = null
            return buildNodes(project, null).map((n) => {
                const old = before.get(n.id)
                const selected = select ? select.has(n.id) : old?.selected ?? false
                const position = dragging.current.has(n.id) && old ? old.position : n.position
                return { ...n, selected, position }
            })
        })
    }, [project])

    // Устройство выбрано извне (добавлено, «Свойства» в меню) — выделяется только оно
    useEffect(() => {
        if (!selectedId) return
        setNodes((prev) =>
            prev.some((n) => (n.selected ?? false) !== (n.id === selectedId))
                ? prev.map((n) => ({ ...n, selected: n.id === selectedId }))
                : prev
        )
    }, [selectedId])

    const selectedNodes = useMemo(() => nodes.filter((n) => n.selected && n.id !== HOST_NODE_ID), [nodes])
    // Устройства без ответа — строкой: провода перестраиваются при смене связи, а не на каждый опрос
    const offlineKey = useProjectStore((s) =>
        Object.entries(s.devices)
            .filter(([, d]) => d.link === 'offline')
            .map(([id]) => id)
            .sort()
            .join(',')
    )
    // Устройства с потерями (диагностика линии) — тоже строкой: провод желтеет, пока потери не пройдут
    const lossyKey = useProjectStore((s) =>
        Object.values(s.diagnostics)
            .flatMap((byDevice) => Object.entries(byDevice))
            .filter(([, st]) => linkQuality(st) === 'poor' || linkQuality(st) === 'bad')
            .map(([id]) => id)
            .sort()
            .join(',')
    )
    // Устройства, в которые идёт запись, — тоже строкой: по проводам до них бегут пакеты
    const writingKey = useProjectStore((s) =>
        Object.entries(s.devices)
            .filter(([, d]) => d.writing)
            .map(([id]) => id)
            .sort()
            .join(',')
    )
    const edges = useMemo(
        () =>
            buildEdges(
                project,
                selectedWire,
                connections,
                new Set(offlineKey ? offlineKey.split(',') : []),
                new Set(lossyKey ? lossyKey.split(',') : []),
                writeRoutes(project, writingKey ? writingKey.split(',') : [])
            ),
        [project, selectedWire, connections, offlineKey, lossyKey, writingKey]
    )
    const shownNodes = useMemo(
        () => (blockedIds.size > 0 ? nodes.map((n) => (blockedIds.has(n.id) ? { ...n, className: 'ff-blocked' } : n)) : nodes),
        [nodes, blockedIds]
    )

    const apply = useCallback(
        async (run: () => Promise<{ project: Project }>): Promise<boolean> => {
            try {
                const { project: next } = await run()
                useProjectStore.getState().applyProject(next)
                return true
            } catch (e) {
                showError(e)
                return false
            }
        },
        [showError]
    )

    /** Середина видимой части схемы: туда встаёт добавленное с панели инструментов. */
    const viewCenter = useCallback(
        (size: { w: number; h: number }): Point => {
            const r = wrapRef.current?.getBoundingClientRect()
            const c = flow.screenToFlowPosition(
                r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: window.innerWidth / 2, y: window.innerHeight / 2 }
            )
            return { x: c.x - size.w / 2, y: c.y - size.h / 2 }
        },
        [flow]
    )

    /** Найденное устройство — выделено и в центре экрана. */
    const focusDevice = useCallback(
        (id: string) => {
            const node = flow.getNode(id)
            if (!node) return
            setSelectedWire(null)
            setNodes((prev) => prev.map((n) => ({ ...n, selected: n.id === id })))
            useProjectStore.getState().selectDevice(id)
            void flow.setCenter(node.position.x + DEVICE_SIZE.w / 2, node.position.y + DEVICE_SIZE.h / 2, {
                zoom: Math.max(flow.getZoom(), 1),
                duration: 300,
            })
        },
        [flow]
    )

    /** Строка состояния: устройства счётчика выделены и видны на экране. */
    const pickDevices = useCallback(
        (ids: string[]) => {
            const set = new Set(ids)
            setSelectedWire(null)
            setNodes((prev) => prev.map((n) => ({ ...n, selected: set.has(n.id) })))
            useProjectStore.getState().selectDevice(ids.length === 1 ? ids[0] : null)
            void flow.fitView({ nodes: ids.map((id) => ({ id })), padding: 0.35, maxZoom: 1.2, duration: 300 })
        },
        [flow]
    )

    // ===========================================================================
    // ПЕРЕМЕЩЕНИЕ (перетаскивание, стрелки): только координаты, наложение отклоняется
    // ===========================================================================

    const onNodesChange = useCallback((changes: NodeChange[]) => {
        // Удаление — только через меню и Delete (с подтверждением): остальное применяется как есть
        setNodes((nds) => applyNodeChanges(changes.filter((c) => c.type !== 'remove'), nds))
    }, [])

    /** Боковая панель — когда выделено ровно одно устройство. */
    const onSelectionChange = useCallback(({ nodes: picked }: { nodes: Node[] }) => {
        const single = picked.length === 1 && picked[0].type === 'device' ? picked[0].id : null
        if (useProjectStore.getState().selectedDeviceId !== single) useProjectStore.getState().selectDevice(single)
    }, [])

    /**
     * Узлы группы, легшие на неподвижные узлы. Наложение — по фактическим размерам на экране
     * (устройства, ПК, комментарии); узлы группы между собой не сравниваются — их взаимное положение не меняется.
     */
    const overlapping = useCallback(
        (moved: Node[]) => {
            const ids = new Set(moved.map((n) => n.id))
            const fixed = flow.getNodes().filter((o) => !ids.has(o.id))
            return moved.filter((n) => fixed.some((o) => rectsOverlap(rectOf(n), rectOf(o))))
        },
        [flow]
    )

    // ===========================================================================
    // КОММЕНТАРИИ (весь список уходит одним запросом)
    // ===========================================================================

    const saveNotes = useCallback(
        (notes: Project['canvas']['notes']) => apply(() => runtimeApi.updateCanvas({ notes })),
        [apply]
    )

    /** Пустой текст — комментарий удаляется. */
    const saveNote = useCallback(
        (id: string, text: string) => {
            const notes = project.canvas.notes
            void saveNotes(
                text.trim() ? notes.map((n) => (n.id === id ? { ...n, text } : n)) : notes.filter((n) => n.id !== id)
            )
        },
        [project, saveNotes]
    )

    const addNote = useCallback(
        async (position: Point) => {
            const id = uuidV4()
            // Новый комментарий встаёт на ближайшее свободное место, как и устройство
            const at = findFreeSpot(flow.getNodes().map(rectOf), position, { w: NOTE_WIDTH, h: noteHeight('') })
            if (await saveNotes([...project.canvas.notes, { id, text: '', position: at }])) setEditingNote(id)
        },
        [project, saveNotes, flow]
    )

    /** Перемещение одного узла или группы: координаты всех — одним запросом (один шаг отмены). */
    const onNodeDragStop = useCallback(
        async (_: unknown, node: Node, moved: Node[]) => {
            const group = moved.length > 0 ? moved : [node]
            dragging.current = new Set()
            setBlockedIds(new Set())
            const restore = () =>
                setNodes((prev) => {
                    const selected = new Set(prev.filter((n) => n.selected).map((n) => n.id))
                    return buildNodes(project, null).map((n) => ({ ...n, selected: selected.has(n.id) }))
                })
            if (overlapping(group).length > 0) {
                toast.warning(t('canvas.overlap'))
                restore()
                return
            }
            const positions = Object.fromEntries(
                group.map((n) => [n.id, { x: Math.round(n.position.x), y: Math.round(n.position.y) }])
            )
            if (!(await apply(() => runtimeApi.updateCanvas({ positions })))) restore()
        },
        [project, overlapping, apply, t]
    )

    // ===========================================================================
    // ПРОВОДА
    // ===========================================================================

    /** Ручка ПК — id окружения, ручка устройства — протокол. Разные протоколы не соединяются. */
    const toWire = useCallback(
        (c: Connection | Edge) => {
            const end = (node: string, handle: string | null | undefined) => {
                if (!handle) return null
                if (node !== HOST_NODE_ID) return { id: node, kind: handle as Protocol }
                const env = project.environments.find((e) => e.id === handle)
                return env ? { id: env.id, kind: env.kind } : null
            }
            const a = end(c.source, c.sourceHandle)
            const b = end(c.target, c.targetHandle)
            if (!a || !b || a.kind !== b.kind) return null
            return { kind: a.kind, a: a.id, b: b.id }
        },
        [project]
    )

    const withWire = useCallback(
        (wire: { kind: Protocol; a: string; b: string }): Project => ({
            ...project,
            canvas: { ...project.canvas, wires: [...project.canvas.wires, { id: uuidV4(), ...wire }] },
        }),
        [project]
    )

    // Те же правила, что проверяет сервер: подсветка ручки сразу при протягивании
    const isValidConnection = useCallback(
        (c: Connection | Edge) => {
            const wire = toWire(c)
            return wire !== null && checkTopology(withWire(wire)).length === 0
        },
        [toWire, withWire]
    )

    const onConnect = useCallback(
        (c: Connection) => {
            const wire = toWire(c)
            if (!wire) return
            const next = withWire(wire)
            // Адреса устройств, впервые попавших на линию, должны подходить протоколу и быть свободны
            if (ProjectSchema.safeParse(next).success) {
                void apply(() => runtimeApi.addWire(wire))
                return
            }
            const before = getLines(project)
            const after = getDeviceLines(next)
            const joined = project.devices.filter((d) => after.has(d.id) && !before.has(d.id))
            const env = project.environments.find((e) => e.id === after.get(joined[0]?.id ?? ''))
            if (env && joined.length > 0) setAttach({ wire, env, devices: joined })
            else toast.error(t('canvas.wireRejected'))
        },
        [toWire, withWire, project, apply, t]
    )

    const onConnectStart = useCallback(
        (_: unknown, { nodeId, handleId }: OnConnectStartParams) => {
            const wire = toWire({ source: nodeId ?? '', sourceHandle: handleId, target: nodeId ?? '', targetHandle: handleId })
            setLineKind(wire?.kind ?? null)
        },
        [toWire]
    )

    // Отпустили провод на неподходящем порту — объясняем почему, а не молчим
    const onConnectEnd = useCallback(
        (_: unknown, state: FinalConnectionState) => {
            setLineKind(null)
            if (!state.fromHandle || !state.toHandle || state.isValid) return
            const c = {
                source: state.fromHandle.nodeId,
                sourceHandle: state.fromHandle.id ?? null,
                target: state.toHandle.nodeId,
                targetHandle: state.toHandle.id ?? null,
            }
            const wire = toWire(c)
            if (!wire) {
                const kindOf = (node: string, handle: string | null | undefined) =>
                    node === HOST_NODE_ID ? project.environments.find((e) => e.id === handle)?.kind : (handle as Protocol | undefined)
                const a = kindOf(c.source, c.sourceHandle)
                const b = kindOf(c.target, c.targetHandle)
                toast.error(
                    a && b
                        ? t('canvas.wire.kind', { a: PROTOCOL_INFO[a].label, b: PROTOCOL_INFO[b].label })
                        : t('canvas.wireRejected')
                )
                return
            }
            const issue = checkTopology(withWire(wire))[0]
            toast.error(issue ? t(`canvas.wire.${issue.code}`, issue.params) : t('canvas.wireRejected'))
        },
        [toWire, withWire, project.environments, t]
    )

    const removeWire = useCallback(
        async (wireId: string) => {
            if (await apply(() => runtimeApi.removeWire(wireId))) setSelectedWire(null)
        },
        [apply]
    )

    const removeDevice = useCallback(
        async (deviceId: string) => {
            const device = project.devices.find((d) => d.id === deviceId)
            if (!device) return
            const ok = await confirmAction({
                title: t('device.delete'),
                description: t('device.deleteConfirm', { name: device.name }),
                confirmText: t('common.delete'),
                destructive: true,
            })
            if (ok && (await apply(() => runtimeApi.removeDevice(deviceId)))) toast.success(t('device.deleted'))
        },
        [project, apply, t]
    )

    /** Удаление выделенного одним шагом отмены; с устройствами — с подтверждением. */
    const removeSelected = useCallback(
        async (picked: Node[]) => {
            const deviceIds = picked.filter((n) => n.type === 'device').map((n) => n.id)
            const noteIds = picked.filter((n) => n.type === 'note').map((n) => n.id)
            if (deviceIds.length + noteIds.length === 0) return
            if (deviceIds.length === 1 && noteIds.length === 0) return void removeDevice(deviceIds[0])
            if (deviceIds.length > 0) {
                const ok = await confirmAction({
                    title: t('canvas.removeSelected.title'),
                    description: t('canvas.removeSelected.text', { devices: deviceIds.length, notes: noteIds.length }),
                    confirmText: t('common.delete'),
                    destructive: true,
                })
                if (!ok) return
            }
            await apply(() => runtimeApi.removeNodes({ deviceIds, noteIds }))
        },
        [apply, removeDevice, t]
    )

    /** Выделенное (или один узел) → буфер: устройства с настройками, провода между ними, комментарии. */
    const copyNodes = useCallback(
        (ids: string[]) => {
            const clip = makeClip(project, new Set(ids))
            if (!clip) return
            writeClipboard(clip)
            setHasClip(true)
            toast(t('canvas.copied', { count: clip.devices.length + clip.notes.length }), { duration: 1500 })
        },
        [project, t]
    )

    /** Вставка у курсора; занято — группа сдвигается вниз, пока не найдётся свободное место. */
    const pasteNodes = useCallback(
        async (at: Point | null, clip: Clip | null = readClipboard()) => {
            if (!clip) return
            const items = [
                ...clip.devices.map((d) => ({ ...d.position, ...DEVICE_SIZE })),
                ...clip.notes.map((n) => ({ ...n.position, w: NOTE_WIDTH, h: noteHeight(n.text) })),
            ]
            const minX = Math.min(...items.map((r) => r.x))
            const minY = Math.min(...items.map((r) => r.y))
            const target =
                at ?? pointer.current ?? flow.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 })
            const occupied = flow.getNodes().map(rectOf)
            const dx = snap(target.x - minX)
            let dy = snap(target.y - minY)
            for (let i = 0; i < 60 && items.some((r) => !isFree({ ...r, x: r.x + dx, y: r.y + dy }, occupied)); i++) dy += GRID * 2
            const shift = (p: Point) => ({ x: p.x + dx, y: p.y + dy })
            try {
                const result = await runtimeApi.paste({
                    devices: clip.devices.map((d) => ({ ...d, name: `${d.name} (${t('canvas.copySuffix')})`, position: shift(d.position) })),
                    wires: clip.wires,
                    notes: clip.notes.map((n) => ({ ...n, position: shift(n.position) })),
                })
                pendingSelect.current = new Set([...result.deviceIds, ...result.noteIds])
                useProjectStore.getState().applyProject(result.project)
            } catch (e) {
                showError(e)
            }
        },
        [flow, showError, t]
    )

    /** Ctrl+D: копия рядом с оригиналом; буфер обмена не меняется. */
    const duplicateNodes = useCallback(
        (ids: string[]) => {
            const clip = makeClip(project, new Set(ids))
            if (!clip) return
            const items = [...clip.devices.map((d) => d.position), ...clip.notes.map((n) => n.position)]
            const at = { x: Math.min(...items.map((p) => p.x)) + GRID * 2, y: Math.min(...items.map((p) => p.y)) + GRID * 2 }
            void pasteNodes(at, clip)
        },
        [project, pasteNodes]
    )

    /** Стрелки: сдвиг выделенного на шаг сетки (Shift — на пять). */
    const nudgeNodes = useCallback(
        (picked: Node[], dx: number, dy: number) => {
            const moved = picked.map((n) => ({ ...n, position: { x: n.position.x + dx, y: n.position.y + dy } }))
            if (overlapping(moved).length > 0) return toast.warning(t('canvas.overlap'))
            const positions = Object.fromEntries(moved.map((n) => [n.id, { x: Math.round(n.position.x), y: Math.round(n.position.y) }]))
            void apply(() => runtimeApi.updateCanvas({ positions }))
        },
        [overlapping, apply, t]
    )

    /** Линии рядами под ПК в порядке цепочки — одним шагом отмены. */
    const arrange = useCallback(async () => {
        const positions = arrangeCanvas(project)
        if (Object.keys(positions).length === 0) return void toast(t('canvas.alreadyArranged'))
        if (!(await apply(() => runtimeApi.updateCanvas({ positions })))) return
        toast.success(t('canvas.arranged'))
        // Узлы перестраиваются после нового проекта — вписываем схему следующим кадром
        setTimeout(() => void flow.fitView({ padding: 0.2, duration: 300 }), 60)
    }, [project, apply, flow, t])

    // Пробел — «рука»: пока зажат, курсор показывает, что схема тянется
    useEffect(() => {
        const down = (e: KeyboardEvent) => e.code === 'Space' && !isTyping() && setHand(true)
        const up = (e: KeyboardEvent) => e.code === 'Space' && setHand(false)
        const blur = () => setHand(false)
        window.addEventListener('keydown', down)
        window.addEventListener('keyup', up)
        window.addEventListener('blur', blur)
        return () => {
            window.removeEventListener('keydown', down)
            window.removeEventListener('keyup', up)
            window.removeEventListener('blur', blur)
        }
    }, [])

    // Клавиши схемы (в полях ввода и открытых окнах — как обычно): шпаргалка — F1 или «?»
    useEffect(() => {
        const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
        const onKey = (e: KeyboardEvent) => {
            if (menu || isTyping() || document.querySelector('[role="dialog"], [role="alertdialog"]')) return
            const ctrl = e.ctrlKey || e.metaKey
            const single = selectedNodes.length === 1 ? selectedNodes[0] : null
            if (e.key === 'F1' || (e.key === '?' && !ctrl)) {
                e.preventDefault()
                setHotkeysOpen(true)
            } else if (e.key === 'Delete' || e.key === 'Backspace') {
                if (selectedWire) void removeWire(selectedWire)
                else void removeSelected(selectedNodes)
            } else if (e.key === 'Escape') {
                setSelectedWire(null)
                setNodes((prev) => (prev.some((n) => n.selected) ? prev.map((n) => ({ ...n, selected: false })) : prev))
                useProjectStore.getState().selectDevice(null)
            } else if (e.key === 'Enter' && single?.type === 'device') {
                e.preventDefault()
                openConfigure(single.id)
            } else if (e.key === 'F2' && single) {
                e.preventDefault()
                if (single.type === 'note') setEditingNote(single.id)
                else if (single.type === 'device') {
                    // Имя правится в боковой панели: она появляется после выбора устройства
                    useProjectStore.getState().selectDevice(single.id)
                    requestAnimationFrame(() => (document.getElementById('device-name') as HTMLInputElement | null)?.select())
                }
            } else if (e.key in ARROWS && !ctrl && selectedNodes.length > 0) {
                e.preventDefault()
                const [x, y] = ARROWS[e.key]
                const step = GRID * (e.shiftKey ? 5 : 1)
                nudgeNodes(selectedNodes, x * step, y * step)
            } else if (ctrl && !e.altKey && !e.shiftKey) {
                if (e.code === 'KeyF') {
                    e.preventDefault()
                    setFindOpen(true)
                } else if (e.code === 'KeyK') {
                    e.preventDefault()
                    setCommandsOpen(true)
                } else if (e.code === 'KeyC' && selectedNodes.length > 0) {
                    e.preventDefault()
                    copyNodes(selectedNodes.map((n) => n.id))
                } else if (e.code === 'KeyV' && readClipboard()) {
                    e.preventDefault()
                    void pasteNodes(null)
                } else if (e.code === 'KeyD' && selectedNodes.length > 0) {
                    e.preventDefault()
                    duplicateNodes(selectedNodes.map((n) => n.id))
                } else if (e.code === 'KeyA') {
                    e.preventDefault()
                    setSelectedWire(null)
                    setNodes((prev) => prev.map((n) => ({ ...n, selected: n.id !== HOST_NODE_ID })))
                }
            }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [menu, selectedWire, selectedNodes, removeWire, removeSelected, copyNodes, pasteNodes, duplicateNodes, nudgeNodes])

    // ===========================================================================
    // КОНТЕКСТНЫЕ МЕНЮ
    // ===========================================================================

    const openMenu = useCallback(
        (e: { preventDefault: () => void; clientX: number; clientY: number }, target: MenuTarget) => {
            e.preventDefault()
            setMenu({ x: e.clientX, y: e.clientY, at: flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }), target })
        },
        [flow]
    )

    const addProfiled = useCallback(
        async (profileRef: string, position: Point) => {
            try {
                const { deviceIds } = await runtimeApi.addDevices([{ profileRef, position, method: 'manual' }])
                if (deviceIds[0]) useProjectStore.getState().selectDevice(deviceIds[0])
            } catch (e) {
                showError(e)
            }
        },
        [showError]
    )

    const protocolItems = useCallback((): MenuEntry[] => {
        const available = new Map(protocols.map((p) => [p.kind, p.available]))
        return PROTOCOLS.map((kind: EnvironmentKind) => {
            const ok = available.get(kind) ?? true
            return {
                label: PROTOCOL_INFO[kind].label,
                color: PROTOCOL_COLORS[kind],
                hint: ok ? undefined : t('setup.protocol.soon'),
                disabled: !ok,
                onSelect: () => setEnvTarget({ kind }),
            }
        })
    }, [protocols, t])

    const lineItems = useCallback((): MenuEntry[] => {
        const hasEnvs = project.environments.length > 0
        return [
            { label: t('canvas.menu.connectAll'), icon: LinkIcon, disabled: !hasEnvs, onSelect: () => void setAllConnections(true) },
            { label: t('canvas.menu.disconnectAll'), icon: Unlink, disabled: !hasEnvs, onSelect: () => void setAllConnections(false) },
        ]
    }, [project.environments.length, setAllConnections, t])

    /** Узел в выделении из нескольких — действие над всем выделенным, иначе над ним одним. */
    const targetIds = useCallback(
        (id: string): string[] =>
            selectedNodes.length > 1 && selectedNodes.some((n) => n.id === id) ? selectedNodes.map((n) => n.id) : [id],
        [selectedNodes]
    )

    const editItems = useCallback(
        (id: string, remove: () => void): MenuEntry[] => {
            const ids = targetIds(id)
            const many = ids.length > 1
            return [
                {
                    label: many ? t('canvas.menu.copySelected', { count: ids.length }) : t('canvas.menu.copy'),
                    icon: Copy,
                    hint: 'Ctrl+C',
                    onSelect: () => copyNodes(ids),
                },
                { label: t('canvas.menu.duplicate'), icon: CopyPlus, hint: 'Ctrl+D', onSelect: () => duplicateNodes(ids) },
                'separator',
                many
                    ? {
                          label: t('canvas.menu.removeSelected', { count: ids.length }),
                          icon: Trash2,
                          hint: 'Del',
                          danger: true,
                          onSelect: () => void removeSelected(selectedNodes),
                      }
                    : { label: t('common.delete'), icon: Trash2, hint: 'Del', danger: true, onSelect: remove },
            ]
        },
        [targetIds, selectedNodes, copyNodes, duplicateNodes, removeSelected, t]
    )

    const menuItems = useMemo((): MenuEntry[] => {
        if (!menu) return []
        const target = menu.target
        switch (target.type) {
            case 'pane':
                return [
                    { label: t('canvas.menu.addDevice'), icon: Plus, onSelect: () => setPickerAt(menu.at) },
                    { label: t('canvas.menu.addNote'), icon: StickyNote, onSelect: () => void addNote(menu.at) },
                    { label: t('canvas.menu.paste'), icon: ClipboardPaste, hint: 'Ctrl+V', disabled: !hasClip, onSelect: () => void pasteNodes(menu.at) },
                    'separator',
                    { label: t('canvas.menu.arrange'), icon: LayoutGrid, onSelect: () => void arrange() },
                    { label: t('canvas.menu.fit'), icon: Maximize, onSelect: () => void flow.fitView({ padding: 0.2, duration: 300 }) },
                ]
            case 'note':
                return [
                    { label: t('canvas.menu.editNote'), icon: PencilLine, hint: 'F2', onSelect: () => setEditingNote(target.noteId) },
                    ...editItems(target.noteId, () => saveNote(target.noteId, '')),
                ]
            case 'host':
                return [{ label: t('canvas.addProtocol'), icon: Cable, items: protocolItems() }, 'separator', ...lineItems()]
            case 'protocols':
                return protocolItems()
            case 'port': {
                const env = project.environments.find((e) => e.id === target.environmentId)
                if (!env) return []
                const c = connections[env.id]
                const enabled = c?.enabled ?? false
                const holder = enabled ? c?.busy : c?.takenBy
                return [
                    { label: t('canvas.menu.configureProtocol'), icon: Settings2, onSelect: () => setEnvTarget({ environmentId: env.id }) },
                    {
                        label: enabled ? t('connection.disconnectShort') : t('connection.connectShort'),
                        icon: enabled ? Unlink : LinkIcon,
                        disabled: c?.available === false,
                        onSelect: () => void toggleConnection(env.id),
                    },
                    ...(holder ? [{ label: t('connection.takeover'), icon: Lock, onSelect: () => void takeOverPort(env.id) }] : []),
                    { label: t('diag.open'), icon: Activity, onSelect: () => setDiagEnv(env.id) },
                    {
                        label: t('canvas.menu.scan'),
                        icon: Radar,
                        disabled: !isLineUp(c) || (c?.scanning ?? false),
                        hint: enabled ? undefined : t('canvas.menu.needsConnection'),
                        onSelect: () => setScanEnv(env.id),
                    },
                    'separator',
                    {
                        label: t('canvas.menu.removeProtocol'),
                        icon: Trash2,
                        danger: true,
                        onSelect: async () => {
                            const ok = await confirmAction({
                                title: t('canvas.menu.removeProtocol'),
                                description: t('canvas.removeProtocolConfirm', { protocol: PROTOCOL_INFO[env.kind].label }),
                                confirmText: t('common.delete'),
                                destructive: true,
                            })
                            if (ok) void apply(() => runtimeApi.removeEnvironment(env.id))
                        },
                    },
                ]
            }
            case 'device': {
                const id = target.deviceId
                const device = project.devices.find((d) => d.id === id)
                if (!device) return []
                const state = useProjectStore.getState()
                const connected = isDeviceConnected(state, id)
                const profile = device.profileRef ? state.profiles[device.profileRef] : undefined
                const wired = getDeviceWireKind(project, id)
                const modbus = device.protocols.some((p) => getProtocolFamily(p) === 'modbus')
                const offline = connected ? undefined : t('canvas.menu.needsConnection')
                // Без перетаскивания: провод от порта ПК с тем же протоколом
                const ports = wired ? [] : project.environments.filter((e) => device.protocols.includes(e.kind))
                const identifyItem: MenuEntry = {
                    label: t('device.identify'),
                    icon: ScanSearch,
                    disabled: !connected,
                    hint: offline,
                    onSelect: async () => {
                        const r = await identify(id)
                        if (r && !r.assigned && r.identification.candidates.length > 1) {
                            openDeviceDialog({ type: 'assign', deviceId: id, candidates: r.identification.candidates })
                        }
                    },
                }
                const assignItem: MenuEntry = {
                    label: device.profileRef ? t('device.changeProfile') : t('device.assignProfile'),
                    icon: PackageSearch,
                    onSelect: () => openDeviceDialog({ type: 'assign', deviceId: id }),
                }
                const lineItem: MenuEntry[] =
                    ports.length > 0
                        ? [
                              {
                                  label: t('canvas.menu.connectTo'),
                                  icon: Cable,
                                  items: ports.map((e) => ({
                                      label: PROTOCOL_INFO[e.kind].label,
                                      color: PROTOCOL_COLORS[e.kind],
                                      hint: describeLink(e.link),
                                      onSelect: () =>
                                          onConnect({ source: HOST_NODE_ID, sourceHandle: e.id, target: id, targetHandle: e.kind }),
                                  })),
                              },
                          ]
                        : wired
                          ? [{ label: t('canvas.menu.detach'), icon: Unplug, onSelect: () => void apply(() => runtimeApi.detachDevice(id)) }]
                          : []
                const edit = editItems(id, () => void removeDevice(id))

                // Без профиля работать не с чем: сначала профиль
                if (!profile) return [assignItem, identifyItem, ...lineItem, 'separator', ...edit]

                return [
                    { label: t('canvas.menu.configure'), icon: SlidersHorizontal, hint: 'Enter', onSelect: () => openConfigure(id) },
                    ...(profile.commissioning
                        ? [{ label: t('commissioning.menu'), icon: Rocket, onSelect: () => openDeviceDialog({ type: 'commissioning', deviceId: id }) }]
                        : []),
                    {
                        label: t('canvas.menu.settings'),
                        icon: Layers,
                        items: [
                            { label: t('copy.button'), icon: ClipboardCopy, onSelect: () => openDeviceDialog({ type: 'copy', deviceId: id }) },
                            { label: t('template.menuSave'), icon: BookmarkPlus, onSelect: () => openDeviceDialog({ type: 'saveTemplate', deviceId: id }) },
                            { label: t('template.menuApply'), icon: FileInput, onSelect: () => openDeviceDialog({ type: 'applyTemplate', deviceId: id }) },
                            {
                                label: t('batch.menu'),
                                icon: Layers,
                                onSelect: () => openDeviceDialog({ type: 'batch', deviceId: id, selection: selectedNodes.map((n) => n.id) }),
                            },
                            'separator',
                            {
                                label: t('drift.menu'),
                                icon: GitCompareArrows,
                                disabled: !connected,
                                hint: offline,
                                onSelect: () => openDeviceDialog({ type: 'drift', deviceId: id }),
                            },
                        ],
                    },
                    {
                        label: t('device.profile'),
                        icon: PackageSearch,
                        items: [
                            identifyItem,
                            assignItem,
                            ...(modbus
                                ? [{ label: t('device.byteOrder'), icon: Binary, onSelect: () => openDeviceDialog({ type: 'byteOrder', deviceId: id }) }]
                                : []),
                        ],
                    },
                    ...lineItem,
                    'separator',
                    ...edit,
                ]
            }
            case 'wire':
                return [
                    { label: t('canvas.menu.removeWire'), icon: Trash2, danger: true, hint: 'Del', onSelect: () => void removeWire(target.wireId) },
                ]
        }
    }, [menu, project, connections, protocolItems, lineItems, addNote, saveNote, toggleConnection, takeOverPort, identify, apply, removeDevice, removeWire, onConnect, flow, t, hasClip, pasteNodes, editItems, selectedNodes, arrange])

    // ===========================================================================
    // ДОБАВИТЬ И НАЙТИ (окна с поиском)
    // ===========================================================================

    const pickerItems = useMemo((): PaletteItem[] => {
        if (!pickerAt) return []
        const order = (c: DeviceCategory) => DEVICE_CATEGORIES.indexOf(c)
        const groupName = (c: DeviceCategory) => (c === 'vfd' ? t('canvas.menu.vfd') : c === 'valve' ? t('canvas.menu.valve') : t('picker.other'))
        const models = catalog.entries
            .filter((e) => e.versions.length > 0)
            .sort((a, b) => order(a.category) - order(b.category) || a.vendor.localeCompare(b.vendor) || a.model.localeCompare(b.model))
            .map((e) => ({
                id: e.versions[0].key,
                label: e.model,
                detail: `${e.vendor} · v${e.versions[0].version}`,
                group: groupName(e.category),
                icon: CATEGORY_ICONS[e.category],
                keywords: Object.values(e.type).join(' '),
            }))
        return [{ id: NO_PROFILE, label: t('picker.noProfile'), detail: t('picker.noProfileHint'), icon: UnknownIcon }, ...models]
    }, [pickerAt, catalog.entries, t])

    const findItems = useMemo((): PaletteItem[] => {
        if (!findOpen) return []
        const profiles = useProjectStore.getState().profiles
        const lines = getLines(project)
        const envIndex = new Map(project.environments.map((e, i) => [e.id, i]))
        const rank = (id: string) => envIndex.get(lines.get(id) ?? '') ?? project.environments.length
        return [...project.devices]
            .sort((a, b) => rank(a.id) - rank(b.id))
            .map((d) => {
                const env = project.environments.find((e) => e.id === lines.get(d.id))
                const profile = d.profileRef ? profiles[d.profileRef] : undefined
                return {
                    id: d.id,
                    label: d.name,
                    detail: [profile?.model, env && d.address ? formatDeviceAddress(d.address, env) : null].filter(Boolean).join(' · '),
                    group: env ? lineLabel(env) : t('find.detached'),
                    color: env ? PROTOCOL_COLORS[env.kind] : undefined,
                    keywords: profile ? `${profile.vendor} ${profile.model}` : undefined,
                }
            })
    }, [findOpen, project, t])

    // Рамки линий — по координатам узлов React Flow: во время перетаскивания рамка идёт за устройством
    const bands = useMemo(() => {
        const at = new Map(nodes.map((n) => [n.id, n.position]))
        return getLineBands(project, (id) => at.get(id)).flatMap((b) => {
            const env = project.environments.find((e) => e.id === b.environmentId)
            return env ? [{ ...b, color: PROTOCOL_COLORS[env.kind], label: lineLabel(env) }] : []
        })
    }, [nodes, project])

    // Цвет устройства на мини-карте — цвет его линии
    const lineColors = useMemo(() => {
        const lines = getLines(project)
        const kinds = new Map(project.environments.map((e) => [e.id, e.kind]))
        const out = new Map<string, string>()
        for (const [deviceId, envId] of lines) {
            const kind = kinds.get(envId)
            if (kind) out.set(deviceId, PROTOCOL_COLORS[kind])
        }
        return out
    }, [project])

    const menuTitle = useMemo(() => {
        if (!menu) return undefined
        const target = menu.target
        if (target.type === 'device') return project.devices.find((d) => d.id === target.deviceId)?.name
        if (target.type === 'port') {
            const env = project.environments.find((e) => e.id === target.environmentId)
            return env ? PROTOCOL_INFO[env.kind].label : undefined
        }
        if (target.type === 'host') return t('canvas.host')
        if (target.type === 'protocols') return t('canvas.addProtocol')
        if (target.type === 'wire') {
            const wire = project.canvas.wires.find((w) => w.id === target.wireId)
            return wire ? PROTOCOL_INFO[wire.kind].label : undefined
        }
        return undefined
    }, [menu, project, t])

    const commands = useMemo<CanvasCommands>(
        () => ({
            addDevice: () => setPickerAt(viewCenter(DEVICE_SIZE)),
            addNote: () => void addNote(viewCenter({ w: NOTE_WIDTH, h: noteHeight('') })),
            arrange: () => void arrange(),
            fit: () => void flow.fitView({ padding: 0.2, duration: 300 }),
            focusDevice,
            diagnostics: setDiagEnv,
            scan: setScanEnv,
            lineSettings: (environmentId) => setEnvTarget({ environmentId }),
            keys: () => setHotkeysOpen(true),
        }),
        [viewCenter, addNote, arrange, flow, focusDevice]
    )

    const closeMenu = useCallback(() => setMenu(null), [])
    const actions = useMemo<CanvasActions>(
        () => ({
            openMenu,
            editingNote,
            setEditingNote,
            saveNote,
            hoverKind,
            setHoverKind,
            configurePort: (environmentId: string) => setEnvTarget({ environmentId }),
            togglePort: (environmentId: string) => void toggleConnection(environmentId),
            openProtocols: (e: React.MouseEvent) => {
                e.stopPropagation()
                openMenu(e, { type: 'protocols' })
            },
        }),
        [openMenu, editingNote, saveNote, hoverKind, toggleConnection]
    )

    return (
        <CanvasContext.Provider value={actions}>
            <div
                ref={wrapRef}
                className={cn('ff-canvas relative h-full w-full bg-canvas', hand && 'ff-hand')}
                onMouseMove={(e) => {
                    pointer.current = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY })
                }}
            >
                <ReactFlow
                    nodes={shownNodes}
                    edges={edges}
                    nodeTypes={nodeTypes}
                    edgeTypes={edgeTypes}
                    onNodesChange={onNodesChange}
                    nodesDraggable
                    nodeDragThreshold={4}
                    nodesConnectable
                    elementsSelectable
                    selectionOnDrag
                    // Колесо и два пальца — прокрутка схемы, Ctrl + колесо и щипок — масштаб, как в редакторах схем
                    panOnScroll
                    panOnDrag={[1]}
                    panActivationKeyCode="Space"
                    zoomOnDoubleClick={false}
                    multiSelectionKeyCode={['Control', 'Meta']}
                    onSelectionChange={onSelectionChange}
                    deleteKeyCode={null}
                    connectionMode={ConnectionMode.Loose}
                    connectionRadius={48}
                    isValidConnection={isValidConnection}
                    onConnect={onConnect}
                    onConnectStart={onConnectStart}
                    onConnectEnd={onConnectEnd}
                    connectionLineStyle={{
                        stroke: lineKind ? PROTOCOL_COLORS[lineKind] : 'hsl(var(--muted-foreground))',
                        strokeWidth: 2.5,
                        strokeDasharray: '6 4',
                    }}
                    snapToGrid
                    snapGrid={[12, 12]}
                    minZoom={0.2}
                    maxZoom={2.5}
                    fitView
                    fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
                    proOptions={{ hideAttribution: true }}
                    colorMode={theme}
                    onNodeClick={() => setSelectedWire(null)}
                    onNodeDoubleClick={(_, node) => {
                        if (node.type === 'device') openConfigure(node.id)
                        else if (node.type === 'note') setEditingNote(node.id)
                    }}
                    onEdgeClick={(_, edge) => setSelectedWire(edge.id)}
                    onPaneClick={() => setSelectedWire(null)}
                    onNodeDragStart={(_, node, moved) => {
                        dragging.current = new Set((moved.length > 0 ? moved : [node]).map((n) => n.id))
                    }}
                    onNodeDrag={(_, node, moved) =>
                        setBlockedIds(new Set(overlapping(moved.length > 0 ? moved : [node]).map((n) => n.id)))
                    }
                    onNodeDragStop={(e, node, moved) => void onNodeDragStop(e, node, moved)}
                    onPaneContextMenu={(e) => openMenu(e, { type: 'pane' })}
                    onNodeContextMenu={(e, node) =>
                        openMenu(
                            e,
                            node.type === 'device'
                                ? { type: 'device', deviceId: node.id }
                                : node.type === 'note'
                                    ? { type: 'note', noteId: node.id }
                                    : { type: 'host' }
                        )
                    }
                    onEdgeContextMenu={(e, edge) => {
                        setSelectedWire(edge.id)
                        openMenu(e, { type: 'wire', wireId: edge.id })
                    }}
                    onMoveStart={closeMenu}
                >
                    {/* Мелкая сетка и крупная каждые 5 клеток — цвета холста из темы */}
                    <Background id="minor" variant={BackgroundVariant.Lines} gap={24} color="hsl(var(--canvas-grid-minor))" lineWidth={1} />
                    <Background id="major" variant={BackgroundVariant.Lines} gap={120} color="hsl(var(--canvas-grid-major))" lineWidth={1} />
                    {/* Рамка линии под проводами и узлами (z-index ниже нуля в слое схемы), щелчки проходят насквозь */}
                    <ViewportPortal>
                        {bands.map((b) => (
                            <div
                                key={b.environmentId}
                                className="absolute -z-10 rounded-lg border"
                                // Цвет линии с прозрачностью: #RRGGBB + альфа (0F ≈ 6 %, 59 ≈ 35 %)
                                style={{ left: b.x, top: b.y, width: b.w, height: b.h, background: `${b.color}0F`, borderColor: `${b.color}59` }}
                            >
                                <span className="absolute bottom-1 left-3 right-3 flex items-center gap-1.5 text-2xs font-medium leading-[14px] text-muted-foreground">
                                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: b.color }} />
                                    <span className="truncate">{b.label}</span>
                                </span>
                            </div>
                        ))}
                    </ViewportPortal>
                    {minimap && (
                        <MiniMap
                            pannable
                            zoomable
                            position="bottom-right"
                            ariaLabel={t('canvas.tool.minimap')}
                            nodeBorderRadius={6}
                            nodeColor={(n) =>
                                n.type === 'host'
                                    ? 'hsl(var(--foreground) / 0.55)'
                                    : n.type === 'note'
                                      ? 'hsl(var(--muted-foreground) / 0.3)'
                                      : lineColors.get(n.id) ?? 'hsl(var(--muted-foreground) / 0.45)'
                            }
                        />
                    )}
                </ReactFlow>

                <CanvasStatusBar onPick={pickDevices} />
                {project.devices.length === 0 && (
                    <EmptyCanvasHint
                        lines={project.environments}
                        lineUp={(id) => isLineUp(connections[id])}
                        onAddLine={(e) => {
                            const r = e.currentTarget.getBoundingClientRect()
                            openMenu({ preventDefault() {}, clientX: r.left, clientY: r.bottom + 4 }, { type: 'protocols' })
                        }}
                        onScan={setScanEnv}
                        onAddDevice={() => setPickerAt(viewCenter(DEVICE_SIZE))}
                    />
                )}
                <CanvasToolbar
                    onAddDevice={() => setPickerAt(viewCenter(DEVICE_SIZE))}
                    onAddNote={() => void addNote(viewCenter({ w: NOTE_WIDTH, h: noteHeight('') }))}
                    onArrange={() => void arrange()}
                    onFind={() => setFindOpen(true)}
                    onKeys={() => setHotkeysOpen(true)}
                />

                {menu && <ContextMenu x={menu.x} y={menu.y} title={menuTitle} items={menuItems} onClose={closeMenu} />}
            </div>

            <EnvironmentDialog target={envTarget} onClose={() => setEnvTarget(null)} />
            <HotkeysDialog open={hotkeysOpen} onOpenChange={setHotkeysOpen} />
            <ScanDialog environmentId={scanEnv} onClose={() => setScanEnv(null)} />
            <DiagnosticsDialog environmentId={diagEnv} onClose={() => setDiagEnv(null)} />
            <NewDeviceDialog position={newDeviceAt} onClose={() => setNewDeviceAt(null)} />
            <AttachDialog request={attach} onClose={() => setAttach(null)} />
            <Palette
                open={pickerAt !== null}
                onOpenChange={(open) => !open && setPickerAt(null)}
                title={t('picker.title')}
                placeholder={t('picker.search')}
                empty={catalog.loading ? t('canvas.menu.loading') : t('picker.empty')}
                keys={t('picker.keys')}
                items={pickerItems}
                onPick={(id) => {
                    if (!pickerAt) return
                    if (id === NO_PROFILE) setNewDeviceAt(pickerAt)
                    else void addProfiled(id, pickerAt)
                }}
            />
            <CommandPalette open={commandsOpen} onOpenChange={setCommandsOpen} commands={commands} />
            <Palette
                open={findOpen}
                onOpenChange={setFindOpen}
                title={t('find.title')}
                placeholder={t('find.search')}
                empty={t('find.empty')}
                keys={t('find.keys')}
                items={findItems}
                onPick={focusDevice}
            />
        </CanvasContext.Provider>
    )
}
