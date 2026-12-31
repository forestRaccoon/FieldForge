import { z } from 'zod'
import { UuidSchema, IsoDateSchema, ByteOrderSchema, DEFAULT_BYTE_ORDER, type ByteOrder } from './common.schema'
import { PROTOCOLS, PROTOCOL_INFO, getProtocolFamily, type Protocol, type ProtocolFamily } from './protocol'
import { BACNET_MSTP_BAUD_RATES, parseProfileKey, getProfileByteOrder, type Profile } from './profile.schema'
import { EnvironmentSchema, type ProjectEnvironment } from './environment.schema'
import {
    DeviceAddressSchema,
    formatDeviceAddress,
    getDeviceAddressKeys,
    parseDeviceAddress,
    type DeviceAddress,
} from './device-address'
import { describeLink, getLinkResource } from './link.schema'
import {
    BAND_PAD,
    DEVICE_SIZE,
    GRID,
    HOST_H,
    NOTE_WIDTH,
    ROW_LIMIT,
    findFreeSpot,
    hostWidth,
    isFree,
    noteHeight,
    placeInRows,
    type Rect,
} from './canvas'
import { formatZodIssues, readStringField, type SchemaIssue } from './issues'

export const PROJECT_FORMAT_VERSION = '3.0'
/** Предыдущий формат: одно окружение, устройства привязаны к нему полем environmentId. */
const LEGACY_FORMAT_VERSION = '2.0'

const PositionSchema = z.object({ x: z.number().finite(), y: z.number().finite() }).strict()
export type Position = z.infer<typeof PositionSchema>

export const DISCOVERY_METHODS = [
    'identity', // FC 0x2B / объект 0x1018 / Device
    'fingerprint',
    'scan',
    'manual',
] as const
export type DiscoveryMethod = (typeof DISCOVERY_METHODS)[number]

export const ParameterValueSchema = z.union([z.number().finite(), z.string()])

// =============================================================================
// УСТРОЙСТВО
// =============================================================================

/** Переопределения настроек профиля — по семействам протоколов. */
export const DeviceOverridesSchema = z
    .object({
        modbus: z.object({ byteOrder: ByteOrderSchema.optional() }).strict().optional(),
    })
    .strict()
export type DeviceOverrides = z.infer<typeof DeviceOverridesSchema>

export const ProjectDeviceSchema = z
    .object({
        id: UuidSchema,
        name: z.string().trim().min(1, 'Имя устройства не может быть пустым').max(100),
        enabled: z.boolean().default(true),
        /** Протоколы, которыми устройство может подключаться: из профиля или выбранные при создании. */
        protocols: z.array(z.enum(PROTOCOLS)).min(1),
        /**
         * Адрес на линии, к которой устройство подключено проводами (форма зависит от протокола линии).
         * null — устройство ещё ни разу не подключалось.
         */
        address: DeviceAddressSchema.nullable().default(null),
        position: PositionSchema.default({ x: 0, y: 0 }),
        profileRef: z
            .string()
            .refine((k) => parseProfileKey(k) !== null, 'Ожидается ключ профиля вида vendor.model@1.0.0')
            .nullable(),
        overrides: DeviceOverridesSchema.optional(),
        discovery: z.object({ method: z.enum(DISCOVERY_METHODS), at: IsoDateSchema }).strict(),
        lastSeenAt: IsoDateSchema.optional(),
        /** Только configuration и только отличающиеся от default. */
        values: z.record(z.string(), ParameterValueSchema).default({}),
        notes: z.string().max(10_000).default(''),
        /** Избранные параметры (ключи профиля) — вкладка «Избранное», в порядке добавления. */
        favorites: z.array(z.string().min(1).max(64)).max(500).default([]),
    })
    .strict()

export type ProjectDevice = z.infer<typeof ProjectDeviceSchema>
/** Устройство на линии: адрес проверен схемой проекта под протокол линии. */
export type AttachedDevice = ProjectDevice & { address: DeviceAddress }
export type ProjectDeviceInput = z.input<typeof ProjectDeviceSchema>

// =============================================================================
// СХЕМА: ПРОВОДА
// =============================================================================

/**
 * Провод между двумя узлами: устройство — устройство или окружение (порт протокола на ПК) — устройство.
 * Устройство участвует в опросе, только если по проводам дотягивается до порта ПК.
 */
export const WireSchema = z
    .object({
        id: UuidSchema,
        kind: z.enum(PROTOCOLS),
        a: UuidSchema,
        b: UuidSchema,
    })
    .strict()
export type Wire = z.infer<typeof WireSchema>

/** Текстовый комментарий на схеме: только для людей, на опрос не влияет. */
export const NoteSchema = z
    .object({
        id: UuidSchema,
        text: z.string().max(2000),
        position: PositionSchema,
    })
    .strict()
export type Note = z.infer<typeof NoteSchema>

const CanvasSchema = z
    .object({
        /** Положение узла ПК. */
        host: PositionSchema.default({ x: 0, y: 0 }),
        wires: z.array(WireSchema).default([]),
        notes: z.array(NoteSchema).max(500).default([]),
    })
    .strict()

// =============================================================================
// META И ПРОЕКТ
// =============================================================================

const ProjectMetaSchema = z
    .object({
        projectId: UuidSchema,
        name: z.string().trim().min(1, 'Имя проекта не может быть пустым').max(200),
        description: z.string().max(10_000).optional(),
        createdAt: IsoDateSchema,
        modifiedAt: IsoDateSchema,
        /** Автосохранение раз в 2 минуты при несохранённых изменениях. */
        autosave: z.boolean().default(true),
        /** Фоновая сверка конфигурации с проектом при первом подключении устройства за сессию. */
        driftCheck: z.boolean().default(false),
        lastScan: z
            .object({
                at: IsoDateSchema,
                foundCount: z.number().int().nonnegative(),
                identifiedCount: z.number().int().nonnegative(),
            })
            .strict()
            .optional(),
    })
    .strict()
export type ProjectMeta = z.infer<typeof ProjectMetaSchema>

const ProjectObjectSchema = z
    .object({
        formatVersion: z.literal(PROJECT_FORMAT_VERSION),
        meta: ProjectMetaSchema,
        /** Протоколы ПК: у каждого свой канал (COM-порт, сетевой интерфейс, CAN-адаптер). */
        environments: z.array(EnvironmentSchema).max(16).default([]),
        devices: z.array(ProjectDeviceSchema).default([]),
        canvas: CanvasSchema.default({}),
    })
    .strict()

export const ProjectSchema = ProjectObjectSchema.superRefine((project, ctx) => {
    const add = (path: (string | number)[], message: string) =>
        ctx.addIssue({ code: z.ZodIssueCode.custom, path, message })

    const envIds = new Set<string>()
    const resources = new Map<string, string>()
    project.environments.forEach((env, i) => {
        if (envIds.has(env.id)) add(['environments', i, 'id'], `id окружения "${env.id}" повторяется`)
        envIds.add(env.id)
        if (env.kind === 'bacnet-mstp' && !(BACNET_MSTP_BAUD_RATES as readonly number[]).includes(env.link.baudRate)) {
            add(['environments', i, 'link', 'baudRate'], `Скорости MS/TP: ${BACNET_MSTP_BAUD_RATES.join(', ')}`)
        }
        // COM-порт и CAN-адаптер открываются одним протоколом: второму нужен свой переходник
        const resource = getLinkResource(env.link)
        if (resource) {
            const owner = resources.get(resource)
            if (owner) add(['environments', i, 'link'], `${describeLink(env.link)} уже занят протоколом ${owner}`)
            else resources.set(resource, PROTOCOL_INFO[env.kind].label)
        }
    })

    const deviceIds = new Set<string>()
    project.devices.forEach((device, i) => {
        if (deviceIds.has(device.id)) add(['devices', i, 'id'], `id устройства "${device.id}" повторяется`)
        deviceIds.add(device.id)
        if (new Set(device.protocols).size !== device.protocols.length) {
            add(['devices', i, 'protocols'], 'Протоколы не должны повторяться')
        }
    })

    for (const issue of checkTopology(project)) add(issue.path, issue.message)

    // Адреса проверяются у подключённых устройств: в пределах линии они уникальны
    const lines = getDeviceLines(project)
    const envById = new Map(project.environments.map((e) => [e.id, e]))
    const owners = new Map<string, string>()
    project.devices.forEach((device, i) => {
        const envId = lines.get(device.id)
        const env = envId ? envById.get(envId) : undefined
        if (!env) return
        if (!device.address || !parseDeviceAddress(env.kind, device.address)) {
            add(['devices', i, 'address'], `Нужен адрес устройства "${device.name}" для ${PROTOCOL_INFO[env.kind].label}`)
            return
        }
        for (const key of getDeviceAddressKeys(device.address, env)) {
            const owner = owners.get(`${env.id}|${key}`)
            if (owner) {
                add(['devices', i, 'address'], `Адрес ${formatDeviceAddress(device.address, env)} уже занят устройством "${owner}"`)
                return
            }
        }
        for (const key of getDeviceAddressKeys(device.address, env)) owners.set(`${env.id}|${key}`, device.name)
    })
})

export type Project = z.infer<typeof ProjectSchema>
export type ProjectInput = z.input<typeof ProjectSchema>

// =============================================================================
// ХЕЛПЕРЫ
// =============================================================================

export function getEnvironmentFamily(env: ProjectEnvironment): ProtocolFamily {
    return getProtocolFamily(env.kind)
}

export function getEnvironment(project: Project, id: string): ProjectEnvironment | null {
    return project.environments.find((e) => e.id === id) ?? null
}

// =============================================================================
// ТОПОЛОГИЯ
// =============================================================================

type TopologyInput = Pick<Project, 'environments' | 'devices' | 'canvas'>

/** Нарушения правил соединения: протокол провода, дубликаты, один протокол на устройство, одна линия — один порт ПК. */
export interface TopologyIssue {
    path: (string | number)[]
    message: string
    /** Причина для подписи в интерфейсе (canvas.wire.<code>): провод, отклонённый при протягивании. */
    code: TopologyCode
    params?: Record<string, string>
}

export type TopologyCode = 'self' | 'ports' | 'portKind' | 'unsupported' | 'busy' | 'missing' | 'duplicate' | 'twoPorts'

export function checkTopology(project: TopologyInput): TopologyIssue[] {
    const issues: TopologyIssue[] = []
    const envById = new Map(project.environments.map((e) => [e.id, e]))
    const deviceById = new Map(project.devices.map((d) => [d.id, d]))
    const seen = new Set<string>()
    const deviceKind = new Map<string, Protocol>()

    project.canvas.wires.forEach((w, i) => {
        const add = (code: TopologyCode, message: string, params?: Record<string, string>) =>
            issues.push({ path: ['canvas', 'wires', i], message, code, params })
        const label = PROTOCOL_INFO[w.kind].label
        if (w.a === w.b) return add('self', 'Провод не может соединять узел с самим собой')
        const ends = [w.a, w.b]
        if (ends.every((id) => envById.has(id))) return add('ports', 'Порты ПК нельзя соединять между собой')
        for (const id of ends) {
            const env = envById.get(id)
            const device = deviceById.get(id)
            if (env) {
                if (env.kind !== w.kind) {
                    const port = PROTOCOL_INFO[env.kind].label
                    return add('portKind', `Провод ${label} нельзя подключить к порту ${port}`, { protocol: label, port })
                }
            } else if (device) {
                if (!device.protocols.includes(w.kind)) {
                    return add('unsupported', `Устройство "${device.name}" не поддерживает ${label}`, { device: device.name, protocol: label })
                }
                const other = deviceKind.get(id)
                if (other && other !== w.kind) {
                    const protocol = PROTOCOL_INFO[other].label
                    return add('busy', `Устройство "${device.name}" уже подключено по ${protocol}`, { device: device.name, protocol })
                }
                deviceKind.set(id, w.kind)
            } else {
                return add('missing', `Узел ${id} не найден`)
            }
        }
        const key = [w.a, w.b].sort().join('|')
        if (seen.has(key)) return add('duplicate', 'Эти узлы уже соединены')
        seen.add(key)
    })

    // Линия (связная группа проводов) питается не больше чем от одного порта ПК
    const adjacency = buildAdjacency(project.canvas.wires)
    for (const env of project.environments) {
        for (const id of walk(adjacency, env.id)) {
            if (id !== env.id && envById.has(id)) {
                issues.push({ path: ['canvas', 'wires'], message: 'Одна линия не может идти к двум портам ПК', code: 'twoPorts' })
                return issues
            }
        }
    }
    return issues
}

function buildAdjacency(wires: readonly Wire[]): Map<string, string[]> {
    const adjacency = new Map<string, string[]>()
    const link = (from: string, to: string) => {
        const list = adjacency.get(from)
        if (list) list.push(to)
        else adjacency.set(from, [to])
    }
    for (const w of wires) {
        link(w.a, w.b)
        link(w.b, w.a)
    }
    return adjacency
}

function walk(adjacency: Map<string, string[]>, start: string): Set<string> {
    const visited = new Set([start])
    const queue = [start]
    while (queue.length > 0) {
        for (const next of adjacency.get(queue.shift()!) ?? []) {
            if (visited.has(next)) continue
            visited.add(next)
            queue.push(next)
        }
    }
    return visited
}

/**
 * Устройство → окружение, до порта которого оно дотягивается по проводам.
 * Устройств без пути к ПК в карте нет: они отключены и не опрашиваются.
 */
export function getDeviceLines(project: TopologyInput): Map<string, string> {
    const adjacency = buildAdjacency(project.canvas.wires)
    const deviceIds = new Set(project.devices.map((d) => d.id))
    const lines = new Map<string, string>()
    for (const env of project.environments) {
        for (const id of walk(adjacency, env.id)) if (deviceIds.has(id) && !lines.has(id)) lines.set(id, env.id)
    }
    return lines
}

/**
 * Провода от порта окружения envId до устройства — кратчайший путь, по порядку от ПК; нет пути — пусто.
 * reverse — провод записан от устройства к ПК (a дальше от ПК): обмен к устройству идёт по нему от b к a.
 */
export function getWireRoute(project: TopologyInput, envId: string, deviceId: string): Array<{ wireId: string; reverse: boolean }> {
    // Обход от устройства; prev — откуда пришли (на шаг ближе к устройству) и по какому проводу
    const prev = new Map<string, { node: string; wire: Wire }>()
    const queue = [deviceId]
    const seen = new Set(queue)
    while (queue.length > 0 && !prev.has(envId)) {
        const at = queue.shift()!
        for (const w of project.canvas.wires) {
            const next = w.a === at ? w.b : w.b === at ? w.a : null
            if (next === null || seen.has(next)) continue
            seen.add(next)
            prev.set(next, { node: at, wire: w })
            queue.push(next)
        }
    }
    const route: Array<{ wireId: string; reverse: boolean }> = []
    for (let n = envId, step = prev.get(n); step; n = step.node, step = prev.get(n)) route.push({ wireId: step.wire.id, reverse: step.wire.a !== n })
    return route
}

/** Устройства, подключённые к линии окружения envId. */
export function getAttachedDevices(project: Project, lines: Map<string, string>, envId: string): AttachedDevice[] {
    return project.devices.filter((d): d is AttachedDevice => lines.get(d.id) === envId && d.address !== null)
}

export function getDeviceEnvironment(project: Project, deviceId: string): ProjectEnvironment | null {
    const envId = getDeviceLines(project).get(deviceId)
    return envId ? getEnvironment(project, envId) : null
}

/**
 * Провода без узла nodeId, но линия не рвётся: его соседи соединяются цепочкой между собой.
 * newId — id для новых проводов.
 */
export function removeNodeWires(wires: readonly Wire[], nodeId: string, newId: () => string): Wire[] {
    const kept = wires.filter((w) => w.a !== nodeId && w.b !== nodeId)
    const touching = wires.filter((w) => w.a === nodeId || w.b === nodeId)
    // У устройства провода одного протокола, поэтому соседи совместимы между собой
    const neighbours = [...new Set(touching.map((w) => (w.a === nodeId ? w.b : w.a)))]
    const linked = (a: string, b: string) => kept.some((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a))
    for (let i = 1; i < neighbours.length; i++) {
        const [a, b] = [neighbours[i - 1], neighbours[i]]
        if (!linked(a, b)) kept.push({ id: newId(), kind: touching[0].kind, a, b })
    }
    return kept
}

/** Протокол, по которому устройство подключено проводами (даже если линия не доходит до ПК). */
export function getDeviceWireKind(project: Pick<Project, 'canvas'>, deviceId: string): Protocol | null {
    return project.canvas.wires.find((w) => w.a === deviceId || w.b === deviceId)?.kind ?? null
}

/** Прямоугольники узлов на схеме; exceptId — узел, который сейчас перемещают. */
export function getNodeRects(project: Pick<Project, 'environments' | 'devices' | 'canvas'>, exceptId?: string): Rect[] {
    const rects: Rect[] = []
    if (exceptId !== HOST_NODE_ID) {
        rects.push({ ...project.canvas.host, w: hostWidth(project.environments.length), h: HOST_H })
    }
    for (const d of project.devices) if (d.id !== exceptId) rects.push({ ...d.position, ...DEVICE_SIZE })
    for (const n of project.canvas.notes) {
        if (n.id !== exceptId) rects.push({ ...n.position, w: NOTE_WIDTH, h: noteHeight(n.text) })
    }
    return rects
}

/** id узла ПК на схеме (у устройств и окружений — UUID). */
export const HOST_NODE_ID = 'host'

/** Под узлом ПК: туда расставляются найденные и перенесённые устройства. */
export function getRowsOrigin(project: { canvas: { host: Position } }): { x: number; y: number } {
    return { x: project.canvas.host.x, y: project.canvas.host.y + HOST_H + 120 }
}

/**
 * «Упорядочить схему»: ПК остаётся на месте, под ним — ряд на каждую линию в порядке цепочки от порта
 * (длинная переносится по ROW_LIMIT), затем устройства вне линий — соединённые проводами рядом.
 * Комментарий остаётся, где был, если не лёг на узел; иначе — на ближайшее свободное место.
 * Возвращает новые координаты только тех узлов, что сдвинулись.
 */
export function arrangeCanvas(project: TopologyInput): Record<string, Position> {
    const adjacency = buildAdjacency(project.canvas.wires)
    const deviceIds = new Set(project.devices.map((d) => d.id))
    const placed = new Set<string>()
    const take = (start: string) => {
        const ids = [...walk(adjacency, start)].filter((id) => deviceIds.has(id) && !placed.has(id))
        ids.forEach((id) => placed.add(id))
        return ids
    }
    const rows = project.environments.map((env) => take(env.id)).filter((ids) => ids.length > 0)
    const detached = project.devices.flatMap((d) => (placed.has(d.id) ? [] : take(d.id)))
    if (detached.length > 0) rows.push(detached)

    const origin = getRowsOrigin(project)
    const stepX = DEVICE_SIZE.w + GRID * 2
    // Между рядами — рамки линий с подписью и шиной проводов (BAND_PAD) и зазор между рамками
    const stepY = DEVICE_SIZE.h + GRID * 4
    const next: Record<string, Position> = {}
    let y = origin.y
    for (const ids of rows) {
        ids.forEach((id, i) => {
            next[id] = { x: origin.x + (i % ROW_LIMIT) * stepX, y: y + Math.floor(i / ROW_LIMIT) * stepY }
        })
        y += Math.ceil(ids.length / ROW_LIMIT) * stepY
    }

    const occupied: Rect[] = [
        { ...project.canvas.host, w: hostWidth(project.environments.length), h: HOST_H },
        ...Object.values(next).map((p) => ({ ...p, ...DEVICE_SIZE })),
    ]
    for (const note of project.canvas.notes) {
        const size = { w: NOTE_WIDTH, h: noteHeight(note.text) }
        const at = isFree({ ...note.position, ...size }, occupied) ? note.position : findFreeSpot(occupied, note.position, size)
        occupied.push({ ...at, ...size })
        next[note.id] = at
    }

    const current = new Map<string, Position>([
        ...project.devices.map((d) => [d.id, d.position] as const),
        ...project.canvas.notes.map((n) => [n.id, n.position] as const),
    ])
    return Object.fromEntries(
        Object.entries(next).filter(([id, p]) => {
            const was = current.get(id)
            return !was || was.x !== p.x || was.y !== p.y
        })
    )
}

/**
 * Рамки линий на схеме: по одной на каждую линию с устройствами — вокруг её устройств с отступами BAND_PAD.
 * Координаты берутся у вызывающего: во время перетаскивания рамка идёт за узлами, а не за сохранённым проектом.
 */
export function getLineBands(project: TopologyInput, positionOf: (id: string) => Position | undefined): Array<Rect & { environmentId: string }> {
    const boxes = new Map<string, { x1: number; y1: number; x2: number; y2: number }>()
    for (const [deviceId, envId] of getDeviceLines(project)) {
        const p = positionOf(deviceId)
        if (!p) continue
        const b = boxes.get(envId)
        const x2 = p.x + DEVICE_SIZE.w
        const y2 = p.y + DEVICE_SIZE.h
        boxes.set(
            envId,
            b
                ? { x1: Math.min(b.x1, p.x), y1: Math.min(b.y1, p.y), x2: Math.max(b.x2, x2), y2: Math.max(b.y2, y2) }
                : { x1: p.x, y1: p.y, x2, y2 }
        )
    }
    return project.environments.flatMap((env) => {
        const b = boxes.get(env.id)
        if (!b) return []
        return [
            {
                environmentId: env.id,
                x: b.x1 - BAND_PAD.x,
                y: b.y1 - BAND_PAD.top,
                w: b.x2 - b.x1 + BAND_PAD.x * 2,
                h: b.y2 - b.y1 + BAND_PAD.top + BAND_PAD.bottom,
            },
        ]
    })
}

export function isDeviceIdentified(device: ProjectDevice): device is ProjectDevice & { profileRef: string } {
    return device.profileRef !== null
}

export function getUsedProfileKeys(project: Project): string[] {
    const keys = new Set<string>()
    for (const d of project.devices) if (d.profileRef) keys.add(d.profileRef)
    return Array.from(keys)
}

export function profileSupportsEnvironment(profile: Profile, env: Pick<ProjectEnvironment, 'kind'>): boolean {
    return profile.protocols.includes(env.kind)
}

/** Modbus: overrides устройства → defaults профиля → ABCD. */
export function getDeviceByteOrder(device: Pick<ProjectDevice, 'overrides'>, profile: Profile | null): ByteOrder {
    return device.overrides?.modbus?.byteOrder ?? (profile ? getProfileByteOrder(profile) : { ...DEFAULT_BYTE_ORDER })
}

export function isByteOrderOverridden(device: Pick<ProjectDevice, 'overrides'>): boolean {
    return device.overrides?.modbus?.byteOrder !== undefined
}

// =============================================================================
// РАЗБОР ДОКУМЕНТА
// =============================================================================

export type ProjectParseResult =
    | { ok: true; project: Project }
    | { ok: false; reason: 'unsupported-version'; version: string | null; issues: SchemaIssue[] }
    | { ok: false; reason: 'schema'; issues: SchemaIssue[] }

/** Проект формата 2.0 → 3.0: устройства цепочкой подключаются к единственному окружению и расставляются рядами. */
export function upgradeProjectDocument(input: unknown): unknown {
    if (readStringField(input, 'formatVersion') !== LEGACY_FORMAT_VERSION) return input
    const doc = input as Record<string, unknown>
    const envs = Array.isArray(doc.environments) ? (doc.environments as Record<string, unknown>[]) : []
    const env = envs[0]
    const devices = Array.isArray(doc.devices) ? (doc.devices as Record<string, unknown>[]) : []
    if (!env || typeof env.id !== 'string' || typeof env.kind !== 'string') return input

    const host = { x: 0, y: 0 }
    const spots = placeInRows([{ ...host, w: hostWidth(1), h: HOST_H }], getRowsOrigin({ canvas: { host } }), devices.length)
    const wires: Record<string, unknown>[] = []
    let prev = env.id
    const upgraded = devices.map((d, i) => {
        const { environmentId: _removed, ...rest } = d
        if (typeof d.id === 'string') {
            wires.push({ id: deterministicUuid(i), kind: env.kind, a: prev, b: d.id })
            prev = d.id
        }
        return { ...rest, protocols: [env.kind], position: spots[i] }
    })
    return { ...doc, formatVersion: PROJECT_FORMAT_VERSION, devices: upgraded, canvas: { host, wires } }
}

/** Стабильные id проводов при обновлении: один и тот же файл даёт один и тот же результат. */
function deterministicUuid(n: number): string {
    return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
}

export function parseProjectDocument(raw: unknown): ProjectParseResult {
    const input = upgradeProjectDocument(raw)
    const version = readStringField(input, 'formatVersion')
    if (version !== PROJECT_FORMAT_VERSION) {
        return {
            ok: false,
            reason: 'unsupported-version',
            version,
            issues: [
                {
                    path: 'formatVersion',
                    message: version
                        ? `Формат проекта ${version} не поддерживается, ожидается ${PROJECT_FORMAT_VERSION}`
                        : 'Не указан formatVersion',
                },
            ],
        }
    }
    const result = ProjectSchema.safeParse(input)
    if (!result.success) return { ok: false, reason: 'schema', issues: formatZodIssues(result.error, input) }
    return { ok: true, project: result.data }
}