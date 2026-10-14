'use client'

import '@xyflow/react/dist/style.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
    Background,
    BackgroundVariant,
    ConnectionMode,
    Controls,
    ReactFlow,
    ReactFlowProvider,
    applyNodeChanges,
    useKeyPress,
    useReactFlow,
    type Connection,
    type Edge,
    type Node,
    type NodeChange,
} from '@xyflow/react'
import {
    Binary,
    Cable,
    Copy,
    Link as LinkIcon,
    Maximize,
    PackageSearch,
    PanelRight,
    PauseCircle,
    PlayCircle,
    PencilLine,
    Plus,
    Radar,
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
    DEVICE_SIZE,
    HOST_H,
    HOST_NODE_ID,
    PROTOCOLS,
    PROTOCOL_COLORS,
    PROTOCOL_INFO,
    ProjectSchema,
    checkTopology,
    getDeviceLines,
    getDeviceWireKind,
    getNodeRects,
    getProtocolFamily,
    hostWidth,
    isFree,
    type DeviceCategory,
    type EnvironmentKind,
    type Point,
    type Project,
    type Protocol,
} from '@core/models'
import { runtimeApi, systemApi, type ProtocolAvailability } from '@lib/api'
import { confirmAction, getLines, isDeviceConnected, useProjectStore } from '@lib/stores'
import { useDeviceActions, useErrorToast, useProfileCatalog, useProjectCommands } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { AssignProfileDialog } from '@components/project/AssignProfileDialog'
import { ByteOrderDialog } from '@components/project/ByteOrderDialog'
import { CopyValuesDialog } from '@components/project/CopyValuesDialog'
import { EnvironmentDialog, type EnvironmentTarget } from '@components/project/EnvironmentDialog'
import { ScanDialog } from '@components/project/ScanDialog'
import { AttachDialog, type AttachRequest } from './AttachDialog'
import { ConfigureDialog } from './ConfigureDialog'
import { ContextMenu, type MenuEntry } from './ContextMenu'
import { NewDeviceDialog } from './NewDeviceDialog'
import { UnknownIcon, ValveIcon, VfdIcon } from './icons'
import { CanvasContext, DeviceNode, HostNode, NoteNode, type CanvasActions, type MenuTarget } from './nodes'

const nodeTypes = { host: HostNode, device: DeviceNode, note: NoteNode }

type DeviceDialog = { type: 'assign' | 'byteOrder' | 'copy'; deviceId: string; candidates?: string[] }

interface MenuState {
    x: number
    y: number
    /** Точка схемы под курсором: туда встаёт новое устройство. */
    at: Point
    target: MenuTarget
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

function buildEdges(project: Project, selectedWire: string | null): Edge[] {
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
            type: 'smoothstep',
            pathOptions: { borderRadius: 18, offset: 28 },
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

function nodeSize(project: Project, id: string) {
    return id === HOST_NODE_ID ? { w: hostWidth(project.environments.length), h: HOST_H } : DEVICE_SIZE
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
    const project = useProjectStore((s) => s.project)!
    const selectedId = useProjectStore((s) => s.selectedDeviceId)
    const connections = useProjectStore((s) => s.connections)
    const { toggleConnection } = useProjectCommands()
    const { identify } = useDeviceActions(null)
    const catalog = useProfileCatalog(true)
    const shift = useKeyPress('Shift')

    const [nodes, setNodes] = useState<Node[]>(() => buildNodes(project, selectedId))
    const [selectedWire, setSelectedWire] = useState<string | null>(null)
    const [blockedId, setBlockedId] = useState<string | null>(null)
    const [menu, setMenu] = useState<MenuState | null>(null)
    const [protocols, setProtocols] = useState<ProtocolAvailability[]>([])
    const dragging = useRef<string | null>(null)

    const [envTarget, setEnvTarget] = useState<EnvironmentTarget | null>(null)
    const [scanEnv, setScanEnv] = useState<string | null>(null)
    const [newDeviceAt, setNewDeviceAt] = useState<Point | null>(null)
    const [attach, setAttach] = useState<AttachRequest | null>(null)
    const [configureId, setConfigureId] = useState<string | null>(null)
    const [deviceDialog, setDeviceDialog] = useState<DeviceDialog | null>(null)
    const [editingNote, setEditingNote] = useState<string | null>(null)
    const [selectedNote, setSelectedNote] = useState<string | null>(null)

    useEffect(() => {
        systemApi
            .protocols()
            .then((r) => setProtocols(r.protocols))
            .catch(() => setProtocols([]))
    }, [])

    // Новая версия проекта — узлы перестраиваются; перетаскиваемый узел остаётся под курсором
    useEffect(() => {
        setNodes((prev) => {
            const next = buildNodes(project, useProjectStore.getState().selectedDeviceId)
            const id = dragging.current
            const held = id ? prev.find((n) => n.id === id) : undefined
            return held ? next.map((n) => (n.id === id ? { ...n, position: held.position } : n)) : next
        })
    }, [project])

    useEffect(() => {
        setNodes((prev) => prev.map((n) => (n.type === 'device' ? { ...n, selected: n.id === selectedId } : n)))
    }, [selectedId])

    const edges = useMemo(() => buildEdges(project, selectedWire), [project, selectedWire])
    const shownNodes = useMemo(
        () =>
            blockedId || selectedNote
                ? nodes.map((n) =>
                    n.id === blockedId
                        ? { ...n, className: 'ff-blocked' }
                        : n.id === selectedNote
                            ? { ...n, selected: true }
                            : n
                )
                : nodes,
        [nodes, blockedId, selectedNote]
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

    // ===========================================================================
    // ПЕРЕМЕЩЕНИЕ (Shift + ЛКМ): только координаты, наложение отклоняется
    // ===========================================================================

    const onNodesChange = useCallback((changes: NodeChange[]) => {
        // Выделение ведёт стор, удаление — меню: остальное (положение, размеры) применяется как есть
        setNodes((nds) => applyNodeChanges(changes.filter((c) => c.type !== 'select' && c.type !== 'remove'), nds))
    }, [])

    // shortcut: комментарии не участвуют в проверке наложения (размер зависит от текста), при жалобах — мерить node.measured
    const overlaps = useCallback(
        (node: Node) =>
            node.type !== 'note' &&
            !isFree({ ...node.position, ...nodeSize(project, node.id) }, getNodeRects(project, node.id)),
        [project]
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
            const id = crypto.randomUUID()
            const at = { x: Math.round(position.x), y: Math.round(position.y) }
            if (await saveNotes([...project.canvas.notes, { id, text: '', position: at }])) setEditingNote(id)
        },
        [project, saveNotes]
    )

    const onNodeDragStop = useCallback(
        async (_: unknown, node: Node) => {
            dragging.current = null
            setBlockedId(null)
            const restore = () => setNodes(buildNodes(project, useProjectStore.getState().selectedDeviceId))
            if (overlaps(node)) {
                toast.warning(t('canvas.overlap'))
                restore()
                return
            }
            const position = { x: Math.round(node.position.x), y: Math.round(node.position.y) }
            const ok =
                node.id === HOST_NODE_ID
                    ? await apply(() => runtimeApi.updateCanvas({ host: position }))
                    : node.type === 'note'
                        ? await saveNotes(project.canvas.notes.map((n) => (n.id === node.id ? { ...n, position } : n)))
                        : await apply(() => runtimeApi.patchDevice(node.id, { position }))
            if (!ok) restore()
        },
        [project, overlaps, apply, saveNotes, t]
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
            canvas: { ...project.canvas, wires: [...project.canvas.wires, { id: crypto.randomUUID(), ...wire }] },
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

    // Delete: выбранный провод, комментарий или устройство удаляется
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.key !== 'Delete' && e.key !== 'Backspace') || isTyping()) return
            if (selectedWire) void removeWire(selectedWire)
            else if (selectedNote) {
                saveNote(selectedNote, '')
                setSelectedNote(null)
            } else if (selectedId && e.key === 'Delete') void removeDevice(selectedId)
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [selectedWire, selectedNote, selectedId, removeWire, removeDevice, saveNote])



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

    const setAll = useCallback(
        async (connect: boolean) => {
            try {
                const { connections: next } = connect ? await runtimeApi.connect() : await runtimeApi.disconnect()
                for (const [environmentId, connection] of Object.entries(next)) {
                    useProjectStore.getState().applyEvent({ type: 'connection', environmentId, connection })
                }
                toast.info(connect ? t('connection.connected') : t('connection.disconnected'))
            } catch (e) {
                showError(e)
            }
        },
        [showError, t]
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
            { label: t('canvas.menu.connectAll'), icon: LinkIcon, disabled: !hasEnvs, onSelect: () => void setAll(true) },
            { label: t('canvas.menu.disconnectAll'), icon: Unlink, disabled: !hasEnvs, onSelect: () => void setAll(false) },
        ]
    }, [project.environments.length, setAll, t])

    const menuItems = useMemo((): MenuEntry[] => {
        if (!menu) return []
        const target = menu.target
        switch (target.type) {
            case 'pane': {
                // Вид оборудования → вендор → модель
                const vendorItems = (category: DeviceCategory): MenuEntry[] => {
                    const vendors = new Map<string, typeof catalog.entries>()
                    for (const e of catalog.entries) {
                        if (e.category === category) vendors.set(e.vendor, [...(vendors.get(e.vendor) ?? []), e])
                    }
                    const items: MenuEntry[] = Array.from(vendors, ([vendor, models]) => ({
                    label: vendor,
                    items: models.map((m) => ({
                        label: m.model,
                        hint: `v${m.versions[0]?.version ?? ''}`,
                        disabled: m.versions.length === 0,
                        onSelect: () => void addProfiled(m.versions[0].key, menu.at),
                    })),
                    }))
                    return items.length > 0
                        ? items
                        : [{ label: catalog.loading ? t('canvas.menu.loading') : t('canvas.menu.noProfiles'), disabled: true }]
                }
                return [
                    {
                        label: t('canvas.menu.addDevice'),
                        icon: Plus,
                        items: [
                            { label: t('canvas.unknown'), icon: UnknownIcon, onSelect: () => setNewDeviceAt(menu.at) },
                            'separator',
                            { label: t('canvas.menu.vfd'), icon: VfdIcon, items: vendorItems('vfd') },
                            { label: t('canvas.menu.valve'), icon: ValveIcon, items: vendorItems('valve') },
                        ],
                    },
                    { label: t('canvas.menu.addNote'), icon: StickyNote, onSelect: () => void addNote(menu.at) },
                    'separator',
                    { label: t('canvas.menu.fit'), icon: Maximize, onSelect: () => void flow.fitView({ padding: 0.2, duration: 300 }) },
                ]
            }
            case 'note':
                return [
                    { label: t('canvas.menu.editNote'), icon: PencilLine, onSelect: () => setEditingNote(target.noteId) },
                    { label: t('canvas.menu.removeNote'), icon: Trash2, danger: true, onSelect: () => saveNote(target.noteId, '') },
                ]
            case 'host':
                return [{ label: t('canvas.addProtocol'), icon: Cable, items: protocolItems() }, 'separator', ...lineItems()]
            case 'port': {
                const env = project.environments.find((e) => e.id === target.environmentId)
                if (!env) return []
                const c = connections[env.id]
                const enabled = c?.enabled ?? false
                return [
                    { label: t('canvas.menu.configureProtocol'), icon: Settings2, onSelect: () => setEnvTarget({ environmentId: env.id }) },
                    {
                        label: enabled ? t('connection.disconnectShort') : t('connection.connectShort'),
                        icon: enabled ? Unlink : LinkIcon,
                        disabled: c?.available === false,
                        onSelect: () => void toggleConnection(env.id),
                    },
                    {
                        label: t('canvas.menu.scan'),
                        icon: Radar,
                        disabled: !enabled || (c?.scanning ?? false),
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
                return [
                    { label: t('canvas.menu.configure'), icon: SlidersHorizontal, onSelect: () => setConfigureId(id) },
                    { label: t('canvas.menu.properties'), icon: PanelRight, onSelect: () => state.selectDevice(id) },
                    'separator',
                    {
                        label: t('device.identify'),
                        icon: ScanSearch,
                        disabled: !connected,
                        hint: connected ? undefined : t('canvas.menu.needsConnection'),
                        onSelect: async () => {
                            const r = await identify(id)
                            if (r && !r.assigned && r.identification.candidates.length > 1) {
                                setDeviceDialog({ type: 'assign', deviceId: id, candidates: r.identification.candidates })
                            }
                        },
                    },
                    {
                        label: device.profileRef ? t('device.changeProfile') : t('device.assignProfile'),
                        icon: PackageSearch,
                        onSelect: () => setDeviceDialog({ type: 'assign', deviceId: id }),
                    },
                    ...(modbus && profile
                        ? [{ label: t('device.byteOrder'), icon: Binary, onSelect: () => setDeviceDialog({ type: 'byteOrder', deviceId: id }) }]
                        : []),
                    ...(device.profileRef
                        ? [{ label: t('copy.button'), icon: Copy, onSelect: () => setDeviceDialog({ type: 'copy', deviceId: id }) }]
                        : []),
                    'separator',
                    {
                        label: device.enabled ? t('canvas.menu.excludePolling') : t('canvas.menu.includePolling'),
                        icon: device.enabled ? PauseCircle : PlayCircle,
                        onSelect: () => void apply(() => runtimeApi.patchDevice(id, { enabled: !device.enabled })),
                    },
                    ...(wired
                        ? [{ label: t('canvas.menu.detach'), icon: Unplug, onSelect: () => void apply(() => runtimeApi.detachDevice(id)) }]
                        : []),
                    { label: t('device.delete'), icon: Trash2, danger: true, onSelect: () => void removeDevice(id) },
                ]
            }
            case 'wire':
                return [
                    { label: t('canvas.menu.removeWire'), icon: Trash2, danger: true, onSelect: () => void removeWire(target.wireId) },
                ]
        }
    }, [menu, project, connections, catalog, protocolItems, lineItems, addProfiled, addNote, saveNote, toggleConnection, identify, apply, removeDevice, removeWire, flow, t])

    const menuTitle = useMemo(() => {
        if (!menu) return undefined
        const target = menu.target
        if (target.type === 'device') return project.devices.find((d) => d.id === target.deviceId)?.name
        if (target.type === 'port') {
            const env = project.environments.find((e) => e.id === target.environmentId)
            return env ? PROTOCOL_INFO[env.kind].label : undefined
        }
        if (target.type === 'host') return t('canvas.host')
        if (target.type === 'wire') {
            const wire = project.canvas.wires.find((w) => w.id === target.wireId)
            return wire ? PROTOCOL_INFO[wire.kind].label : undefined
        }
        return undefined
    }, [menu, project, t])

    const closeMenu = useCallback(() => setMenu(null), [])
    const actions = useMemo<CanvasActions>(
        () => ({ openMenu, editingNote, setEditingNote, saveNote }),
        [openMenu, editingNote, saveNote]
    )

    return (
        <CanvasContext.Provider value={actions}>
            <div className={cn('ff-canvas relative h-full w-full bg-background', shift && 'ff-canvas-move')}>
                <ReactFlow
                    nodes={shownNodes}
                    edges={edges}
                    nodeTypes={nodeTypes}
                    onNodesChange={onNodesChange}
                    nodesDraggable={shift}
                    nodesConnectable
                    elementsSelectable
                    selectionKeyCode={null}
                    multiSelectionKeyCode={null}
                    deleteKeyCode={null}
                    connectionMode={ConnectionMode.Loose}
                    connectionRadius={48}
                    isValidConnection={isValidConnection}
                    onConnect={onConnect}
                    connectionLineStyle={{ stroke: 'hsl(var(--muted-foreground))', strokeWidth: 2, strokeDasharray: '5 4' }}
                    snapToGrid
                    snapGrid={[12, 12]}
                    minZoom={0.2}
                    maxZoom={2.5}
                    fitView
                    fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
                    proOptions={{ hideAttribution: true }}
                    colorMode="dark"
                    onNodeClick={(_, node) => {
                        setSelectedWire(null)
                        setSelectedNote(node.type === 'note' ? node.id : null)
                        useProjectStore.getState().selectDevice(node.type === 'device' ? node.id : null)
                    }}
                    onEdgeClick={(_, edge) => {
                        setSelectedWire(edge.id)
                        setSelectedNote(null)
                    }}
                    onPaneClick={() => {
                        setSelectedWire(null)
                        setSelectedNote(null)
                        useProjectStore.getState().selectDevice(null)
                    }}
                    onNodeDragStart={(_, node) => {
                        dragging.current = node.id
                    }}
                    onNodeDrag={(_, node) => setBlockedId(overlaps(node) ? node.id : null)}
                    onNodeDragStop={(e, node) => void onNodeDragStop(e, node)}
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
                    {/* Мелкая, еле заметная сетка и крупная каждые 5 клеток */}
                    {/* Цвета линий — от --border темы приложения */}
                    <Background id="minor" variant={BackgroundVariant.Lines} gap={24} color="hsl(var(--border) / 0.45)" lineWidth={1} />
                    <Background id="major" variant={BackgroundVariant.Lines} gap={120} color="hsl(var(--border) / 0.9)" lineWidth={1} />
                    <Controls showInteractive={false} position="bottom-left" />
                </ReactFlow>

                <div className="pointer-events-none absolute bottom-3 right-3 max-w-[60%] rounded-md border bg-card/80 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                    {t('canvas.help')}
                </div>

                {menu && <ContextMenu x={menu.x} y={menu.y} title={menuTitle} items={menuItems} onClose={closeMenu} />}
            </div>

            <EnvironmentDialog target={envTarget} onClose={() => setEnvTarget(null)} />
            <ScanDialog environmentId={scanEnv} onClose={() => setScanEnv(null)} />
            <NewDeviceDialog position={newDeviceAt} onClose={() => setNewDeviceAt(null)} />
            <AttachDialog request={attach} onClose={() => setAttach(null)} />
            <ConfigureDialog deviceId={configureId} onClose={() => setConfigureId(null)} />
            {deviceDialog && (
                <>
                    <AssignProfileDialog
                        open={deviceDialog.type === 'assign'}
                        onOpenChange={(v) => !v && setDeviceDialog(null)}
                        deviceId={deviceDialog.deviceId}
                        candidates={deviceDialog.candidates}
                    />
                    <ByteOrderDialog
                        open={deviceDialog.type === 'byteOrder'}
                        onOpenChange={(v) => !v && setDeviceDialog(null)}
                        deviceId={deviceDialog.deviceId}
                    />
                    <CopyValuesDialog
                        open={deviceDialog.type === 'copy'}
                        onOpenChange={(v) => !v && setDeviceDialog(null)}
                        deviceId={deviceDialog.deviceId}
                    />
                </>
            )}
        </CanvasContext.Provider>
    )
}
