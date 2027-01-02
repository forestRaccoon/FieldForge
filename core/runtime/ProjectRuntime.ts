import { randomUUID } from 'node:crypto'
import {
    AppError,
    CONNECTION_ROLE_TARGET,
    EnvironmentSchema,
    PROTOCOL_INFO,
    ProjectSchema,
    applyAddressRole,
    describeLink,
    findFreeSpot,
    formatDeviceAddress,
    formatZodIssues,
    getAttachedDevices,
    getDeviceAddressKey,
    getDeviceLines,
    getDeviceWireKind,
    getLinkPatchForRole,
    getNodeRects,
    getRowsOrigin,
    getUsedProfileKeys,
    isAppError,
    isReadable,
    parseDeviceAddress,
    placeInRows,
    HOST_NODE_ID,
    removeNodeWires,
    DEVICE_SIZE,
    type ConnectionRole,
    type DeviceAddress,
    type DiscoveryMethod,
    type ErrorPayload,
    type ParameterValue,
    type Profile,
    type ProfileParameter,
    type Project,
    type ProjectDevice,
    type ProjectEnvironment,
    type Wire,
} from '@core/models'
import { pickAutoAssign } from '@core/identification'
import { profileRegistry } from '@core/profiles'
import {
    appendWriteJournal,
    loadProjectById,
    readWriteJournal,
    resolveProjectProfiles,
    writeProjectFile,
    type WriteJournalEntry,
} from '@core/projects'
import { isProtocolAvailable } from '@core/protocols/catalog'
import { isProtocolError } from '@core/protocols/errors'
import type { LinkStatsSnapshot, ScanFound, ScanProgress } from '@core/protocols'
import { RtuChannel } from '@core/protocols/modbus/channel'
import { detectRtuFormat, type DetectAttempt, type DetectResult } from '@core/protocols/modbus/detect'
import { buildConfigurationSnapshot, validateValue } from '@core/values'
import { Listeners } from '@core/utils/listeners'
import { createLogger } from '@core/utils/logger'
import type { DeviceRuntime } from './DeviceRuntime'
import { EnvironmentRuntime } from './EnvironmentRuntime'
import { toErrorPayload } from './errors'
import { portClaims } from './portClaims'
import { ProjectSimulation } from './ProjectSimulation'
import { onShutdown } from './shutdown'
import {
    AddDeviceRequestSchema,
    ByteOrderRequestSchema,
    CanvasPatchSchema,
    PasteRequestSchema,
    RemoveNodesSchema,
    DevicePatchSchema,
    MetaPatchSchema,
    ReadRequestSchema,
    SimulateRequestSchema,
    WireRequestSchema,
    mergePendingLinkPatch,
    PARAMETER_VIEWS,
    type ConnectionChange,
    type ConnectionInfo,
    type DeviceLiveState,
    type IdentifyResponse,
    type LinkPatch,
    type LiveValue,
    type OpenProjectSummary,
    type PendingLinkPatch,
    type ReadResponse,
    type RuntimeEvent,
    type RuntimeSnapshot,
    type SequencedEvent,
    type ScanResultItem,
    type SimulationState,
    type WatchTarget,
    type WriteKeyResult,
    type WriteResponse,
} from './types'
import { prepareWrites } from './write'

const log = createLogger('ProjectRuntime')

/** Сколько адресов линии пробовать при автоопределении формата: каждый адрес — ещё 32 попытки. */
const DETECT_UNITS = 4

/** Через сколько после закрытия последней вкладки отключать оборудование. */
const IDLE_DISCONNECT_MS = 10_000
/** Период автосохранения: файл пишется, только если есть несохранённые изменения. */
const AUTOSAVE_MS = 2 * 60_000
/** Глубина истории отмены. */
const HISTORY_LIMIT = 100

interface OpenState {
    project: Project
    fileName: string
    dirty: boolean
    profiles: Map<string, Profile>
    missing: string[]
    /** Устройство → окружение, до порта которого оно дотягивается проводами. */
    lines: Map<string, string>
    /** Окружения с драйвером. */
    envs: Map<string, EnvironmentRuntime>
    /** Окружения без драйвера (протокол ещё не реализован): причина. */
    unavailable: Map<string, string>
    pendingLinkPatch: PendingLinkPatch | null
    /** Вместо оборудования — имитаторы; null — обычная работа. В файл не пишется. */
    simulation: ProjectSimulation | null
    /** Прежние версии проекта для отмены и отменённые — для возврата. */
    undo: Project[]
    redo: Project[]
}

export interface ScanRuntimeCallbacks {
    onProgress?: (progress: ScanProgress) => void
    onFound?: (item: ScanResultItem) => void
}

/** Окружение без id — в теле запроса. */
function readEnvironmentInput(input: unknown): Record<string, unknown> {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
        throw new AppError('bad-request', 'Ожидаются настройки окружения')
    }
    return input as Record<string, unknown>
}

/**
 * Открытый проект — единственный источник правды.
 * Клиент присылает команды, сервер применяет их и рассылает события.
 * Каждое окружение (порт протокола на ПК) — своя линия со своим драйвером и опросом.
 */
class ProjectRuntimeImpl {
    private state: OpenState | null = null
    private readonly listeners = new Listeners<SequencedEvent>()
    private subscribers = 0
    private idleTimer: ReturnType<typeof setTimeout> | null = null
    private idleDisconnected = false
    private lock: Promise<unknown> = Promise.resolve()
    private autosaveTimer: ReturnType<typeof setInterval> | null = null
    private seq = 0

    // ===========================================================================
    // ОТКРЫТИЕ И ЗАКРЫТИЕ
    // ===========================================================================

    /** Тот же проект — возвращает текущее состояние (несохранённые изменения не теряются). */
    open(projectId: string): Promise<RuntimeSnapshot> {
        return this.exclusive(async () => {
            if (this.state?.project.meta.projectId === projectId) {
                this.idleDisconnected = false
                await this.connectAll(this.state)
                this.idleIfUnwatched()
                return this.snapshot()
            }

            await this.closeInternal()

            const { project, fileName } = await loadProjectById(projectId)
            const { profiles, missing } = await resolveProjectProfiles(project)
            const s: OpenState = {
                project,
                fileName,
                dirty: false,
                profiles,
                missing,
                lines: getDeviceLines(project),
                envs: new Map(),
                unavailable: new Map(),
                pendingLinkPatch: null,
                simulation: null,
                undo: [],
                redo: [],
            }
            for (const env of project.environments) this.createEnvRuntime(s, env)
            this.startAutosave()

            this.state = s
            this.idleDisconnected = false
            await this.connectAll(s)

            log.info(`Открыт проект ${project.meta.name}: ${project.devices.length} устройств, ${s.envs.size} линий`)
            this.idleIfUnwatched()
            const snapshot = this.snapshot()
            this.emit({ type: 'snapshot', snapshot })
            return snapshot
        })
    }

    close(): Promise<void> {
        return this.exclusive(() => this.closeInternal())
    }

    private async closeInternal(): Promise<void> {
        const s = this.state
        if (!s) return
        this.state = null
        this.clearIdle()
        if (this.autosaveTimer) clearInterval(this.autosaveTimer)
        this.autosaveTimer = null
        for (const rt of s.envs.values()) await this.release(rt)
        this.emit({ type: 'closed' })
        log.info(`Закрыт проект ${s.project.meta.name}`)
    }

    getSnapshot(): RuntimeSnapshot | null {
        return this.state ? this.snapshot() : null
    }

    requireSnapshot(): RuntimeSnapshot {
        return this.snapshot()
    }

    isOpen(): boolean {
        return this.state !== null
    }

    get subscriberCount(): number {
        return this.subscribers
    }

    /** Сводка для списка открытых проектов: рельс, главная. */
    getSummary(): OpenProjectSummary | null {
        const s = this.state
        if (!s) return null
        const connections = s.project.environments.map((env) => this.getConnection(s, env))
        const states = Array.from(s.envs.values()).flatMap((rt) => Object.values(rt.getDeviceStates()))
        return {
            projectId: s.project.meta.projectId,
            name: s.project.meta.name,
            dirty: s.dirty,
            windows: this.subscribers,
            lines: {
                total: connections.length,
                connected: connections.filter((c) => c.enabled && !c.busy && c.state === 'connected').length,
                busy: connections.filter((c) => c.busy).length,
            },
            devices: {
                total: s.project.devices.length,
                online: states.filter((d) => d.link === 'online').length,
                offline: states.filter((d) => d.link === 'offline').length,
            },
            simulation: s.simulation !== null,
        }
    }

    // ===========================================================================
    // СВЯЗЬ
    // ===========================================================================

    /** Все линии; environmentId — одна. takeover — забрать порт линии у другого открытого проекта. */
    connect(environmentId?: string, options: { takeover?: boolean } = {}): Promise<void> {
        return this.exclusive(async () => {
            const s = this.require()
            this.idleDisconnected = false
            if (environmentId) await this.requireEnv(s, environmentId).connect(options)
            else await this.connectAll(s)
            // Окно закрылось, пока шло подключение, — без подписчиков порт не держим
            this.idleIfUnwatched()
        })
    }

    disconnect(environmentId?: string): Promise<void> {
        return this.exclusive(async () => {
            const s = this.require()
            this.idleDisconnected = false
            if (environmentId) await this.requireEnv(s, environmentId).disconnect()
            else for (const rt of s.envs.values()) await rt.disconnect()
        })
    }

    /**
     * Имитация вместо оборудования: порты ПК освобождаются, за устройства отвечают имитаторы со значениями проекта.
     * В файл и журнал из неё ничего не попадает. После выключения линии подключаются к оборудованию, кроме отключённых до неё.
     */
    setSimulation(enabled: boolean): Promise<RuntimeSnapshot> {
        return this.exclusive(async () => {
            const s = this.require()
            if ((s.simulation !== null) === enabled) return this.snapshot()
            if (s.project.devices.some((d) => (this.findDeviceRuntime(s, d.id)?.writing ?? 0) > 0)) {
                throw new AppError('conflict', 'Дождитесь её окончания и переключите ещё раз', { reason: 'writing' })
            }
            const off = s.simulation?.off ?? new Set(Array.from(s.envs.values()).flatMap((rt) => (rt.enabled ? [] : [rt.env.id])))
            // Прочитанное с оборудования остаётся в проекте: вместе с линиями закроются и его значения
            s.project = { ...s.project, devices: this.devicesAsRead(s) }

            for (const rt of s.envs.values()) await this.release(rt)
            s.envs.clear()
            s.simulation = enabled ? new ProjectSimulation(off) : null
            s.simulation?.sync(s.project, s.lines, s.profiles)
            for (const env of s.project.environments) this.createEnvRuntime(s, env)
            this.emit({ type: 'snapshot', snapshot: this.snapshot() })

            this.idleDisconnected = false
            for (const rt of s.envs.values()) if (enabled || !off.has(rt.env.id)) await this.connectLine(rt)
            log.info(`${s.project.meta.name}: имитация ${enabled ? 'включена' : 'выключена'}`)
            this.idleIfUnwatched()
            return this.snapshot()
        })
    }

    /** Состояние имитатора («работает», «авария») или значение, которое с оборудования только читается; сразу перечитывается. */
    async simulate(deviceId: string, input: unknown): Promise<ReadResponse> {
        const req = SimulateRequestSchema.parse(input)
        const dev = this.requireActive(deviceId)
        const sim = this.require().simulation?.get(deviceId)
        if (!sim) throw new AppError('conflict', 'Проект работает с оборудованием', { deviceId, reason: 'not-simulated' })
        if (!('key' in req)) {
            sim.applyStatus(req.running, req.fault)
            const status = sim.profile?.status
            return this.read(deviceId, { keys: [status?.source, status?.fault?.source, status?.fault?.code].filter((k) => k !== undefined) })
        }
        const p = dev.getParameter(req.key)
        if (!p || !sim.params.has(req.key)) throw new AppError('not-found', `Параметр ${req.key} не имитируется`, { key: req.key })
        const issue = validateValue(p, req.value)
        if (issue) throw new AppError('value-invalid', `Недопустимое значение параметра ${req.key}`, { key: req.key, reason: issue.code, ...issue.params })
        sim.set(req.key, req.value)
        return this.read(deviceId, { keys: [req.key] })
    }

    /** Поиск устройств и перебор скорости нужны настоящей линии. */
    private requireEquipment(s: OpenState): void {
        if (s.simulation) throw new AppError('conflict', 'Поиск устройств и подбор скорости работают только на настоящей линии', { reason: 'simulation' })
    }

    /** Обнулить счётчики обмена линии (диагностика). */
    resetDiagnostics(environmentId: string): void {
        this.requireEnv(this.require(), environmentId).resetDiagnostics()
    }

    /**
     * Скорость и формат линии Modbus RTU перебором на порту port (порт из формы — его могли сменить, не сохранив).
     * Линия на это время отключается, порт держится за перебором: ни эта линия, ни другой проект его не откроют.
     * Адреса — устройств линии (до DETECT_UNITS), без устройств — 1.
     */
    async detectSerialFormat(
        environmentId: string,
        port: string,
        signal: AbortSignal,
        onAttempt: (attempt: DetectAttempt) => void
    ): Promise<DetectResult | null> {
        const s = this.require()
        this.requireEquipment(s)
        const rt = this.requireEnv(s, environmentId)
        const env = rt.env
        if (env.kind !== 'modbus-rtu') throw new AppError('bad-request', 'Скорость и формат определяются только у Modbus RTU')
        if (rt.scanning) throw new AppError('conflict', 'Идёт сканирование линии')
        await this.disconnect(environmentId)

        const units = getAttachedDevices(s.project, getDeviceLines(s.project), env.id)
            .flatMap((d) => {
                const a = parseDeviceAddress('modbus-rtu', d.address)
                return a ? [a.slaveId] : []
            })
            .slice(0, DETECT_UNITS)
        const resource = `serial:${port}`
        const owner = { projectId: s.project.meta.projectId, projectName: s.project.meta.name, environmentId: `${env.id}:detect` }
        const stop = new AbortController()
        const onAbort = () => stop.abort()
        signal.addEventListener('abort', onAbort, { once: true })
        // Порт забрал другой проект — перебор прекращается
        const holder = portClaims.claim(resource, owner, async () => stop.abort())
        if (holder) {
            signal.removeEventListener('abort', onAbort)
            throw new AppError('port-busy', `${port} занят проектом «${holder.projectName}»`, { projectId: holder.projectId })
        }
        try {
            return await detectRtuFormat(
                (format) => new RtuChannel({ path: port, ...format, interFrameDelay: env.protocol.interFrameDelay }),
                units.length > 0 ? units : [1],
                stop.signal,
                onAttempt
            )
        } finally {
            signal.removeEventListener('abort', onAbort)
            portClaims.release(resource, owner)
        }
    }

    // ===========================================================================
    // СОХРАНЕНИЕ
    // ===========================================================================

    /** Раз в AUTOSAVE_MS: несохранённые изменения пишутся в файл, вкладка получает событие autosaved. */
    private startAutosave(): void {
        if (this.autosaveTimer) clearInterval(this.autosaveTimer)
        this.autosaveTimer = setInterval(() => {
            // Автосохранение выключено в настройках проекта — пишет только пользователь
            if (!this.state?.dirty || !this.state.project.meta.autosave) return
            this.save()
                .then(({ fileName }) => {
                    log.info(`Автосохранение: ${fileName}`)
                    this.emit({ type: 'autosaved', fileName })
                })
                .catch((e) => log.warn(`Автосохранение не удалось: ${(e as Error).message}`))
        }, AUTOSAVE_MS)
    }

    /**
     * Устройства со значениями configuration, прочитанными в сессии (отличающиеся от default), остальное — как было.
     * Имитация проекта не меняет: прочитанное в ней — не с оборудования.
     */
    private devicesAsRead(s: OpenState): ProjectDevice[] {
        if (s.simulation) return s.project.devices
        return s.project.devices.map((d) => {
            const dev = this.findDeviceRuntime(s, d.id)
            const profile = d.profileRef ? s.profiles.get(d.profileRef) ?? null : null
            const values =
                profile && dev?.profileState === 'ok'
                    ? buildConfigurationSnapshot(profile, d.values, dev.getLiveConfigValues())
                    : d.values
            const seen = dev?.getLastSeenAt() ?? d.lastSeenAt
            return { ...d, values, ...(seen ? { lastSeenAt: seen } : {}) }
        })
    }

    save(): Promise<{ fileName: string }> {
        return this.exclusive(async () => {
            const s = this.require()
            const prev = s.project
            const { project, fileName } = await writeProjectFile(
                { ...s.project, meta: { ...s.project.meta, modifiedAt: new Date().toISOString() }, devices: this.devicesAsRead(s) },
                { previousFileName: s.fileName }
            )

            s.project = project
            s.fileName = fileName
            s.dirty = false
            await this.syncRuntimes(s, prev, project)
            this.emit({ type: 'project', project, fileName, dirty: false })
            return { fileName }
        })
    }

    // ===========================================================================
    // ИЗМЕНЕНИЯ ПРОЕКТА
    // ===========================================================================

    updateMeta(input: unknown): Promise<Project> {
        return this.exclusive(async () => {
            const patch = MetaPatchSchema.parse(input)
            const s = this.require()
            return this.commit({ ...s.project, meta: { ...s.project.meta, ...patch } })
        })
    }

    /** Новый протокол ПК. Настройки задаются сразу; линия подключается. */
    addEnvironment(input: unknown): Promise<{ project: Project; environmentId: string }> {
        return this.exclusive(async () => {
            const s = this.require()
            const parsed = EnvironmentSchema.safeParse({ ...readEnvironmentInput(input), id: randomUUID() })
            if (!parsed.success) {
                throw new AppError('schema', 'Настройки окружения не прошли проверку', {}, formatZodIssues(parsed.error, input))
            }
            const env = parsed.data
            if (!isProtocolAvailable(env.kind)) {
                throw new AppError('protocol-unsupported', `${PROTOCOL_INFO[env.kind].label} пока не поддерживается`, {
                    kind: env.kind,
                })
            }
            const project = await this.commit({ ...s.project, environments: [...s.project.environments, env] })
            if (!this.idleDisconnected) {
                await s.envs.get(env.id)?.connect().catch((e) => log.warn(`Линия не подключена: ${(e as Error).message}`))
            }
            return { project, environmentId: env.id }
        })
    }

    /** input — окружение целиком без id. Вид окружения сменить нельзя: адреса устройств не подойдут. */
    updateEnvironment(environmentId: string, input: unknown): Promise<Project> {
        return this.exclusive(async () => {
            const raw = readEnvironmentInput(input)
            const s = this.require()
            const current = this.requireEnvironment(s, environmentId)
            if (raw.kind !== current.kind) {
                throw new AppError('bad-request', 'Вид окружения изменить нельзя', { kind: String(raw.kind) })
            }
            const project = await this.commit({
                ...s.project,
                environments: s.project.environments.map((e) => (e.id === environmentId ? { ...raw, id: current.id } : e)),
            })
            if (s.pendingLinkPatch?.environmentId === environmentId) this.setPendingLinkPatch(s, null)
            return project
        })
    }

    /** Протокол убирается с ПК вместе с проводами к его порту: устройства линии становятся отключёнными. */
    removeEnvironment(environmentId: string): Promise<Project> {
        return this.exclusive(async () => {
            const s = this.require()
            this.requireEnvironment(s, environmentId)
            const project = await this.commit({
                ...s.project,
                environments: s.project.environments.filter((e) => e.id !== environmentId),
                canvas: { ...s.project.canvas, wires: s.project.canvas.wires.filter((w) => w.a !== environmentId && w.b !== environmentId) },
            })
            if (s.pendingLinkPatch?.environmentId === environmentId) this.setPendingLinkPatch(s, null)
            return project
        })
    }

    addDevices(requests: unknown[]): Promise<string[]> {
        return this.exclusive(async () => {
            const s = this.require()
            const now = new Date().toISOString()
            const added: ProjectDevice[] = []
            const wires: Wire[] = [...s.project.canvas.wires]
            const rects = getNodeRects(s.project)
            const tails = new Map<string, string>()

            for (const raw of requests) {
                const req = AddDeviceRequestSchema.parse(raw)
                const profile = req.profileRef ? await this.loadProfileFor(req.profileRef) : null
                const protocols = profile ? profile.protocols : req.protocols
                if (!protocols) throw new AppError('bad-request', 'Для устройства без профиля укажите протоколы')

                const env = req.environmentId ? this.requireEnvironment(s, req.environmentId) : null
                if (env && !protocols.includes(env.kind)) {
                    throw new AppError('protocol-unsupported', `Устройство не поддерживает ${PROTOCOL_INFO[env.kind].label}`, {
                        kind: env.kind,
                    })
                }
                if (env && !parseDeviceAddress(env.kind, req.address)) {
                    throw new AppError('bad-request', `Адрес не подходит для ${PROTOCOL_INFO[env.kind].label}`)
                }

                const position = req.position
                    ? findFreeSpot(rects, req.position)
                    : placeInRows(rects, getRowsOrigin(s.project), 1)[0]
                rects.push({ ...position, ...DEVICE_SIZE })

                const id = randomUUID()
                if (env) {
                    // Найденные устройства встают в конец цепочки линии
                    const tail = tails.get(env.id) ?? this.findLineTail(s, env.id)
                    wires.push({ id: randomUUID(), kind: env.kind, a: tail, b: id })
                    tails.set(env.id, id)
                }
                added.push({
                    id,
                    name:
                        req.name ??
                        (profile
                            ? `${profile.vendor} ${profile.model}`
                            : env && req.address
                                ? `Device ${formatDeviceAddress(req.address, env)}`
                                : 'Unknown'),
                    enabled: true,
                    protocols,
                    address: req.address,
                    position,
                    profileRef: req.profileRef,
                    discovery: { method: req.method, at: now },
                    values: {},
                    notes: '',
                    favorites: [],
                })
            }

            await this.commit({
                ...s.project,
                devices: [...s.project.devices, ...added],
                canvas: { ...s.project.canvas, wires },
            })
            return added.map((d) => d.id)
        })
    }

    patchDevice(deviceId: string, input: unknown): Promise<Project> {
        return this.exclusive(async () => {
            const patch = DevicePatchSchema.parse(input)
            return this.updateDevice(deviceId, (d) => ({ ...d, ...patch }))
        })
    }

    removeDevice(deviceId: string): Promise<Project> {
        return this.exclusive(async () => {
            const s = this.require()
            if (!s.project.devices.some((d) => d.id === deviceId)) {
                throw new AppError('device-not-found', 'Устройство не найдено', { deviceId })
            }
            return this.commit({
                ...s.project,
                devices: s.project.devices.filter((d) => d.id !== deviceId),
                canvas: { ...s.project.canvas, wires: removeNodeWires(s.project.canvas.wires, deviceId, randomUUID) },
            })
        })
    }

    /** Смена профиля сбрасывает сохранённые значения и переопределения; протоколы берутся из профиля. */
    assignProfile(deviceId: string, key: string | null, method?: DiscoveryMethod): Promise<Project> {
        return this.exclusive(async () => {
            const s = this.require()
            const current = s.project.devices.find((d) => d.id === deviceId)
            if (!current) throw new AppError('device-not-found', 'Устройство не найдено', { deviceId })
            if (current.profileRef === key) return s.project

            const profile = key !== null ? await this.loadProfileFor(key) : null
            const wired = getDeviceWireKind(s.project, deviceId)
            if (profile && wired && !profile.protocols.includes(wired)) {
                throw new AppError('protocol-unsupported', `Профиль ${key} не поддерживает ${PROTOCOL_INFO[wired].label}`, {
                    key: key ?? '',
                    kind: wired,
                })
            }
            const now = new Date().toISOString()
            return this.updateDevice(deviceId, (d) => {
                const { overrides: _removed, ...rest } = d
                return {
                    ...rest,
                    profileRef: key,
                    protocols: profile ? profile.protocols : d.protocols,
                    values: {},
                    ...(method ? { discovery: { method, at: now } } : {}),
                }
            })
        })
    }

    /** null — вернуть порядок байт из профиля. */
    setByteOrder(deviceId: string, input: unknown): Promise<Project> {
        return this.exclusive(async () => {
            const order = ByteOrderRequestSchema.parse(input)
            return this.updateDevice(deviceId, (d) => {
                if (order === null) {
                    const { overrides: _removed, ...rest } = d
                    return rest
                }
                return { ...d, overrides: { ...d.overrides, modbus: { ...d.overrides?.modbus, byteOrder: order } } }
            })
        })
    }

    // ===========================================================================
    // ОТМЕНА И ВОЗВРАТ (вся структура проекта: устройства, провода, протоколы, схема)
    // ===========================================================================

    undo(): Promise<Project> {
        return this.exclusive(() => this.travel('undo'))
    }

    redo(): Promise<Project> {
        return this.exclusive(() => this.travel('redo'))
    }

    private async travel(direction: 'undo' | 'redo'): Promise<Project> {
        const s = this.require()
        const from = direction === 'undo' ? s.undo : s.redo
        const to = direction === 'undo' ? s.redo : s.undo
        const target = from.pop()
        if (!target) throw new AppError('bad-request', direction === 'undo' ? 'Нечего отменять' : 'Нечего возвращать')
        const current = s.project
        // Прочитанное с устройств отменой не откатывается
        const now = new Map(current.devices.map((d) => [d.id, d]))
        const devices = target.devices.map((d) => {
            const read = now.get(d.id)
            return read && read.profileRef === d.profileRef ? { ...d, values: read.values, lastSeenAt: read.lastSeenAt } : d
        })
        try {
            const project = await this.commit({ ...target, devices }, { history: false })
            to.push(current)
            this.emitHistory(s)
            return project
        } catch (e) {
            // Версия больше не проходит проверку (например, профиль удалён из каталога) — история не теряется
            from.push(target)
            throw e
        }
    }

    // ===========================================================================
    // СХЕМА: ПРОВОДА И ПОЛОЖЕНИЕ ПК
    // ===========================================================================

    /** Правила соединения проверяет схема проекта: протокол, одна линия — один порт, адреса. */
    addWire(input: unknown): Promise<Project> {
        return this.exclusive(async () => {
            const req = WireRequestSchema.parse(input)
            const s = this.require()
            const devices = s.project.devices.map((d) => {
                const address = req.addresses[d.id]
                return address ? { ...d, address } : d
            })
            return this.commit({
                ...s.project,
                devices,
                canvas: { ...s.project.canvas, wires: [...s.project.canvas.wires, { id: randomUUID(), kind: req.kind, a: req.a, b: req.b }] },
            })
        })
    }

    removeWire(wireId: string): Promise<Project> {
        return this.exclusive(async () => {
            const s = this.require()
            if (!s.project.canvas.wires.some((w) => w.id === wireId)) {
                throw new AppError('not-found', 'Провод не найден', { wireId })
            }
            return this.commit({
                ...s.project,
                canvas: { ...s.project.canvas, wires: s.project.canvas.wires.filter((w) => w.id !== wireId) },
            })
        })
    }

    /** Все провода устройства: оно остаётся на схеме и выпадает из опроса, соседи по линии соединяются напрямую. */
    detachDevice(deviceId: string): Promise<Project> {
        return this.exclusive(async () => {
            const s = this.require()
            return this.commit({
                ...s.project,
                canvas: { ...s.project.canvas, wires: removeNodeWires(s.project.canvas.wires, deviceId, randomUUID) },
            })
        })
    }

    updateCanvas(input: unknown): Promise<Project> {
        return this.exclusive(async () => {
            const { positions, ...patch } = CanvasPatchSchema.parse(input)
            const s = this.require()
            const at = (id: string, current: { x: number; y: number }) => positions?.[id] ?? current
            const canvas = { ...s.project.canvas, ...patch }
            return this.commit({
                ...s.project,
                devices: s.project.devices.map((d) => ({ ...d, position: at(d.id, d.position) })),
                canvas: {
                    ...canvas,
                    host: at(HOST_NODE_ID, canvas.host),
                    notes: canvas.notes.map((n) => ({ ...n, position: at(n.id, n.position) })),
                },
            })
        })
    }

    /** Вставка скопированных устройств (без адресов — они вне линий), их проводов и комментариев: один шаг отмены. */
    paste(input: unknown): Promise<{ project: Project; deviceIds: string[]; noteIds: string[] }> {
        return this.exclusive(async () => {
            const req = PasteRequestSchema.parse(input)
            const s = this.require()
            const now = new Date().toISOString()
            const ids = new Map(req.devices.map((d) => [d.ref, randomUUID()]))
            const devices: ProjectDevice[] = req.devices.map((d) => ({
                id: ids.get(d.ref)!,
                name: d.name,
                enabled: true,
                protocols: d.protocols,
                address: null,
                position: d.position,
                profileRef: d.profileRef,
                ...(d.overrides ? { overrides: d.overrides as ProjectDevice['overrides'] } : {}),
                discovery: { method: 'manual', at: now },
                values: d.values,
                notes: d.notes,
                favorites: d.favorites,
            }))
            const wires = req.wires
                .filter((w) => ids.has(w.a) && ids.has(w.b))
                .map((w) => ({ id: randomUUID(), kind: w.kind, a: ids.get(w.a)!, b: ids.get(w.b)! }))
            const notes = req.notes.map((n) => ({ id: randomUUID(), text: n.text, position: n.position }))
            const project = await this.commit({
                ...s.project,
                devices: [...s.project.devices, ...devices],
                canvas: {
                    ...s.project.canvas,
                    wires: [...s.project.canvas.wires, ...wires],
                    notes: [...s.project.canvas.notes, ...notes],
                },
            })
            return { project, deviceIds: devices.map((d) => d.id), noteIds: notes.map((n) => n.id) }
        })
    }

    /** Удаление группы устройств и комментариев одним шагом; линии через удалённые устройства сшиваются. */
    removeNodes(input: unknown): Promise<Project> {
        return this.exclusive(async () => {
            const { deviceIds, noteIds } = RemoveNodesSchema.parse(input)
            const s = this.require()
            let wires = s.project.canvas.wires
            for (const id of deviceIds) wires = removeNodeWires(wires, id, randomUUID)
            const gone = new Set(deviceIds)
            const goneNotes = new Set(noteIds)
            return this.commit({
                ...s.project,
                devices: s.project.devices.filter((d) => !gone.has(d.id)),
                canvas: { ...s.project.canvas, wires, notes: s.project.canvas.notes.filter((n) => !goneNotes.has(n.id)) },
            })
        })
    }

    // ===========================================================================
    // ОТЛОЖЕННЫЕ НАСТРОЙКИ ШИНЫ
    // ===========================================================================

    /** Применить настройки шины, предложенные после записи параметра (скорость и т. п.). */
    applyPendingLinkPatch(): Promise<Project> {
        return this.exclusive(async () => {
            const s = this.require()
            const pending = s.pendingLinkPatch
            if (!pending) throw new AppError('bad-request', 'Нет отложенных изменений настроек шины')
            const env = this.requireEnvironment(s, pending.environmentId)
            const project = await this.commit({
                ...s.project,
                environments: s.project.environments.map((e) =>
                    e.id === env.id ? { ...env, link: { ...env.link, ...pending.patch } } : e
                ),
            })
            this.setPendingLinkPatch(s, null)
            return project
        })
    }

    discardPendingLinkPatch(): void {
        this.setPendingLinkPatch(this.require(), null)
    }

    // ===========================================================================
    // ОБМЕН С УСТРОЙСТВАМИ
    // ===========================================================================

    async read(deviceId: string, input: unknown, signal?: AbortSignal): Promise<ReadResponse> {
        const req = ReadRequestSchema.parse(input)
        const dev = this.requireActive(deviceId)

        const notFound: Record<string, ErrorPayload> = {}
        let parameters: ProfileParameter[]
        if (req.section) {
            parameters = dev.getReadableParameters(req.section)
        } else {
            parameters = []
            for (const key of req.keys ?? []) {
                const p = dev.getParameter(key)
                if (p && isReadable(p)) parameters.push(p)
                else notFound[key] = new AppError('not-found', `Параметр ${key} не читается`, { key }).toPayload()
            }
        }

        const result = await dev.read(parameters, { priority: req.background ? 'background' : 'user', signal })
        return { values: result.values, errors: { ...notFound, ...result.errors } }
    }

    /**
     * Запись с высшим приоритетом: опросы продолжаются, запись идёт после текущего запроса на шине.
     * После записи — изменение адреса (роль address), предложение настроек шины (роль link), перечитывание.
     */
    async write(
        deviceId: string,
        values: Record<string, ParameterValue>,
        options: { force?: boolean; signal?: AbortSignal } = {}
    ): Promise<WriteResponse> {
        const dev = this.requireActive(deviceId)
        const simulation = this.require().simulation
        // Что было на устройстве до записи — для журнала («было → стало» в акте)
        const before = dev.getLiveValues()
        // Значения проверяются в масштабе устройства: источники вариантов читаются до проверки
        await dev.readVariantSources(Object.keys(values), { priority: 'user', signal: options.signal })
        const { items, errors } = prepareWrites(dev, values, options.force ?? false)

        const results: Record<string, WriteKeyResult> = {}
        for (const [key, error] of Object.entries(errors)) results[key] = { ok: false, error }
        if (items.length === 0) {
            dev.markWritten(results)
            if (!simulation) this.journal(dev, values, before, results)
            return { results, connectionChanges: [] }
        }

        const outcomes = await dev.write(items, { priority: 'user', signal: options.signal })

        const written: ProfileParameter[] = []
        /** Скорость или формат линии: привод перешёл на них раньше, чем ответил, — ответа нет, но запись прошла. */
        const unconfirmed: ProfileParameter[] = []
        for (const item of items) {
            const key = item.parameter.key
            const outcome = outcomes.get(key)
            if (outcome?.ok) {
                results[key] = { ok: true }
                written.push(item.parameter)
            } else {
                const error = outcome && !outcome.ok ? outcome.error : new Error('Нет результата записи')
                if (item.parameter.linkValues && (isProtocolError(error, 'timeout') || isProtocolError(error, 'frame'))) {
                    results[key] = { ok: true, verifyError: toErrorPayload(error) }
                    unconfirmed.push(item.parameter)
                } else {
                    results[key] = { ok: false, error: toErrorPayload(error) }
                }
            }
        }

        // --- роли подключения (имитатор остаётся на своём адресе: проект описывает настоящую линию) ---
        const connectionChanges: ConnectionChange[] = []
        let linkPatch: LinkPatch | null = null
        const rt = this.state && !simulation ? this.findEnvRuntime(this.state, deviceId) : null
        for (const p of simulation ? [] : written) {
            const role = p.connectionRole
            const value = values[p.key]
            if (!role || typeof value !== 'number') continue

            if (CONNECTION_ROLE_TARGET[role] === 'address') {
                const applied = await this.applyAddressChange(deviceId, role, value)
                connectionChanges.push({ role, value, target: 'address', applied })
            } else {
                const patch = rt ? getLinkPatchForRole(rt.env, role, value) : null
                if (patch) linkPatch = { ...(linkPatch ?? {}), ...patch }
                connectionChanges.push({ role, value, target: 'link', applied: false })
            }
        }
        // Значение параметра → настройки линии (профиль: linkValues), только последовательная линия Modbus
        if (rt?.env.kind === 'modbus-rtu') {
            for (const p of [...written, ...unconfirmed]) {
                const patch = p.linkValues?.[String(values[p.key])]
                if (patch) linkPatch = { ...(linkPatch ?? {}), ...patch }
            }
        }
        if (linkPatch && this.state && rt) {
            this.setPendingLinkPatch(
                this.state,
                mergePendingLinkPatch(this.state.pendingLinkPatch, rt.env.id, linkPatch, deviceId, unconfirmed.length > 0)
            )
        }

        // --- перечитывание (по новому адресу, если он сменился) ---
        // Линия устройства сменилась — на старых настройках оно уже не ответит, перечитывать нечем
        const verify = linkPatch ? [] : written.filter(isReadable)
        const current = this.state ? this.findDeviceRuntime(this.state, deviceId) : null
        if (current && verify.length > 0) {
            try {
                const r = await current.read(verify, { priority: 'user', signal: options.signal })
                for (const p of verify) {
                    const lv = r.values[p.key]
                    if (lv) results[p.key].value = lv.value
                    else if (r.errors[p.key]) results[p.key].verifyError = r.errors[p.key]
                }
            } catch (e) {
                const payload = toErrorPayload(e)
                for (const p of verify) results[p.key].verifyError = payload
            }
        }

        // Устройство могло смениться (новый адрес) — итог ставится тому, что на схеме сейчас
        const marked = current ?? dev
        marked.markWritten(results)
        if (simulation) {
            // Только настройки: команда среди незаписанных правок потом выполнилась бы на настоящем приводе
            simulation.record(dev.device, written.filter((p) => dev.getSection(p.key) === 'configuration' && !p.action), values)
            this.emitSimulation(simulation)
        } else this.journal(dev, values, before, results)
        return { results, connectionChanges }
    }

    /** Журнал записи проекта: строка на параметр, дописывается в фоне — запись в устройство не ждёт файла. */
    private journal(
        dev: DeviceRuntime,
        values: Record<string, ParameterValue>,
        before: Record<string, { value: ParameterValue }>,
        results: Record<string, WriteKeyResult>
    ): void {
        const projectId = this.state?.project.meta.projectId
        if (!projectId) return
        const at = new Date().toISOString()
        const entries: WriteJournalEntry[] = Object.entries(results).map(([key, r]) => ({
            at,
            deviceId: dev.id,
            device: dev.device.name,
            key,
            value: values[key],
            ...(before[key] !== undefined ? { before: before[key].value } : {}),
            ok: r.ok,
            ...(r.error ? { error: { code: r.error.code, message: r.error.message, params: r.error.params } } : {}),
        }))
        void appendWriteJournal(projectId, entries)
    }

    /** Журнал записи открытого проекта — для акта ПНР. */
    getWriteJournal(): Promise<WriteJournalEntry[]> {
        return readWriteJournal(this.require().project.meta.projectId)
    }

    /** 0x2B → fingerprint (Modbus) / 0x1018 (CANopen) / Device (BACnet). Одна модель — назначается сразу. */
    async identify(deviceId: string, signal?: AbortSignal): Promise<IdentifyResponse> {
        const s = this.require()
        const rt = this.requireDeviceLine(s, deviceId)
        rt.requireConnected()
        const dev = rt.requireDevice(deviceId)

        await profileRegistry.ensureLoaded()
        const identification = await rt.driver.identify(dev.device.address, profileRegistry.getAll(), {
            priority: 'user',
            signal,
        })

        const assigned = pickAutoAssign(identification.candidates, identification.scores)
        if (assigned && identification.method && assigned !== dev.device.profileRef) {
            await this.assignProfile(deviceId, assigned, identification.method)
        }
        return { identification, assigned }
    }

    /** Проверка перед стартом потока: линия есть, связь включена, сканирование не идёт, параметры верны. */
    validateScanRequest(environmentId: string, input: unknown): unknown {
        this.requireEquipment(this.require())
        const rt = this.requireEnv(this.require(), environmentId)
        const request = rt.validateScanRequest(input)
        rt.requireConnected()
        if (rt.scanning) throw new AppError('scan-in-progress', 'Сканирование уже идёт')
        return request
    }

    async scan(
        environmentId: string,
        input: unknown,
        signal: AbortSignal,
        callbacks: ScanRuntimeCallbacks = {}
    ): Promise<ScanResultItem[]> {
        const s = this.require()
        const rt = this.requireEnv(s, environmentId)
        await profileRegistry.ensureLoaded()
        const request = rt.validateScanRequest(input)

        const toItem = (found: ScanFound): ScanResultItem => ({
            ...found,
            existingDeviceId: this.findDeviceByAddress(environmentId, found.address),
        })

        const found = await rt.scan(profileRegistry.getAll(), request, signal, {
            onProgress: callbacks.onProgress,
            onFound: (f) => callbacks.onFound?.(toItem(f)),
        })
        return found.map(toItem)
    }

    /** Авто-обновление одно на весь проект: включение на одной линии выключает его на остальных. */
    setWatch(target: WatchTarget | null): void {
        if (target && !(PARAMETER_VIEWS as readonly string[]).includes(target.section)) {
            throw new AppError('bad-request', `Неизвестная вкладка: ${target.section}`)
        }
        const s = this.require()
        const rt = target ? this.requireDeviceLine(s, target.deviceId) : null
        for (const other of s.envs.values()) if (other !== rt) other.setWatch(null)
        rt?.setWatch(target)
    }

    // ===========================================================================
    // ПОДПИСКА
    // ===========================================================================

    /**
     * Пока есть подписчики (вкладки с потоком событий), связь держится.
     * После ухода последнего — отключение через IDLE_DISCONNECT_MS; вернувшийся подключает снова.
     */
    subscribe(listener: (event: SequencedEvent) => void): () => void {
        const remove = this.listeners.add(listener)
        this.subscribers++
        this.clearIdle()

        if (this.idleDisconnected && this.state) {
            this.idleDisconnected = false
            void this.connect().catch((e) => log.warn(`Не удалось переподключиться: ${(e as Error).message}`))
        }

        let active = true
        return () => {
            if (!active) return
            active = false
            remove()
            this.subscribers--
            if (this.subscribers === 0) this.scheduleIdle()
        }
    }

    // ===========================================================================
    // ВНУТРЕННЕЕ
    // ===========================================================================

    /** Команды выполняются по одной: нет гонок open/close/save и изменений проекта. */
    private exclusive<T>(fn: () => Promise<T>): Promise<T> {
        const run = this.lock.then(fn, fn)
        this.lock = run.catch(() => undefined)
        return run
    }

    private require(): OpenState {
        if (!this.state) throw new AppError('no-project-open', 'Проект не открыт')
        return this.state
    }

    private requireEnvironment(s: OpenState, environmentId: string): ProjectEnvironment {
        const env = s.project.environments.find((e) => e.id === environmentId)
        if (!env) throw new AppError('not-found', 'Протокол не найден на ПК', { environmentId })
        return env
    }

    /** Линия с драйвером; без драйвера — protocol-unsupported. */
    private requireEnv(s: OpenState, environmentId: string): EnvironmentRuntime {
        const env = this.requireEnvironment(s, environmentId)
        const rt = s.envs.get(environmentId)
        if (!rt) {
            throw new AppError('protocol-unsupported', `${PROTOCOL_INFO[env.kind].label} пока не поддерживается`, {
                kind: env.kind,
            })
        }
        return rt
    }

    private findEnvRuntime(s: OpenState, deviceId: string): EnvironmentRuntime | null {
        const envId = s.lines.get(deviceId)
        return envId ? s.envs.get(envId) ?? null : null
    }

    private findDeviceRuntime(s: OpenState, deviceId: string): DeviceRuntime | null {
        return this.findEnvRuntime(s, deviceId)?.getDevice(deviceId) ?? null
    }

    /** Линия устройства; устройство без пути к ПК — device-detached. */
    private requireDeviceLine(s: OpenState, deviceId: string): EnvironmentRuntime {
        if (!s.project.devices.some((d) => d.id === deviceId)) {
            throw new AppError('device-not-found', 'Устройство не найдено', { deviceId })
        }
        const envId = s.lines.get(deviceId)
        if (!envId) throw new AppError('device-detached', 'Устройство не подключено к ПК', { deviceId })
        return this.requireEnv(s, envId)
    }

    /** Устройство готово к обмену: на линии, профиль есть и подходит, устройство включено, связь включена. */
    private requireActive(deviceId: string): DeviceRuntime {
        const s = this.require()
        const rt = this.requireDeviceLine(s, deviceId)
        const dev = rt.requireDevice(deviceId)
        const key = dev.device.profileRef ?? ''
        switch (dev.profileState) {
            case 'none':
                throw new AppError('device-not-identified', 'Устройству не назначен профиль', { deviceId })
            case 'missing':
                throw new AppError('profile-not-found', `Профиль ${key} отсутствует в каталоге`, { key })
            case 'unsupported':
                throw new AppError('protocol-unsupported', `Профиль ${key} не поддерживает протокол окружения`, { key })
            case 'ok':
                break
        }
        if (!dev.device.enabled) {
            throw new AppError('conflict', 'Устройство отключено в проекте', { deviceId, reason: 'disabled' })
        }
        rt.requireConnected()
        return dev
    }

    /** Записан параметр с ролью address — адрес в проекте меняется, прочитанные значения сохраняются. */
    private async applyAddressChange(deviceId: string, role: ConnectionRole, value: number): Promise<boolean> {
        const s = this.state
        const rt = s ? this.findEnvRuntime(s, deviceId) : null
        const dev = rt?.getDevice(deviceId)
        if (!rt || !dev) return false

        const next: DeviceAddress | null = applyAddressRole(rt.env, dev.device.address, role, value)
        if (!next) return false
        if (JSON.stringify(next) === JSON.stringify(dev.device.address)) return true

        dev.expectedAddress = next
        try {
            // Адрес уже сменён в устройстве записью — такой шаг не отменяется
            await this.exclusive(() => this.updateDevice(deviceId, (d) => ({ ...d, address: next }), { history: false }))
            return true
        } catch (e) {
            dev.expectedAddress = null
            log.warn(`Адрес устройства не обновлён: ${(e as Error).message}`)
            return false
        }
    }

    private setPendingLinkPatch(s: OpenState, pending: PendingLinkPatch | null): void {
        if (JSON.stringify(s.pendingLinkPatch) === JSON.stringify(pending)) return
        s.pendingLinkPatch = pending
        this.emit({ type: 'pendingLinkPatch', pending })
    }

    /** Только наличие в каталоге. Поддержку протокола линии проверяют вызывающие и схема. */
    private async loadProfileFor(key: string): Promise<Profile> {
        const profile = await profileRegistry.getOrLoad(key)
        if (!profile) throw new AppError('profile-not-found', `Профиль ${key} не найден`, { key })
        return profile
    }

    private updateDevice(
        deviceId: string,
        fn: (d: ProjectDevice) => ProjectDevice,
        options?: { history: boolean }
    ): Promise<Project> {
        const s = this.require()
        const index = s.project.devices.findIndex((d) => d.id === deviceId)
        if (index < 0) throw new AppError('device-not-found', 'Устройство не найдено', { deviceId })
        const devices = [...s.project.devices]
        devices[index] = fn(devices[index])
        return this.commit({ ...s.project, devices }, options)
    }

    /** Проверка схемой → профили → линии → событие. history: false — шаг не попадает в отмену. */
    private async commit(next: unknown, { history = true }: { history?: boolean } = {}): Promise<Project> {
        const s = this.require()
        const parsed = ProjectSchema.safeParse(next)
        if (!parsed.success) {
            throw new AppError('schema', 'Изменение не прошло проверку', {}, formatZodIssues(parsed.error, next))
        }

        const project = parsed.data
        const prev = s.project
        s.project = project
        s.dirty = true
        if (history) {
            s.undo.push(prev)
            if (s.undo.length > HISTORY_LIMIT) s.undo.shift()
            s.redo = []
            this.emitHistory(s)
        }

        await this.syncProfiles(s, project)
        await this.syncRuntimes(s, prev, project)

        this.emit({ type: 'project', project, fileName: s.fileName, dirty: true })
        return project
    }

    /** Линии: удалённые закрываются, новые создаются, у остальных обновляются настройки и состав устройств. */
    private async syncRuntimes(s: OpenState, prev: Project, next: Project): Promise<void> {
        const prevLines = s.lines
        const nextLines = getDeviceLines(next)
        s.lines = nextLines
        const nextEnvIds = new Set(next.environments.map((e) => e.id))
        if (s.simulation) {
            const before = s.simulation.written
            s.simulation.sync(next, nextLines, s.profiles)
            if (s.simulation.written !== before) this.emitSimulation(s.simulation)
        }

        for (const [id, rt] of s.envs) {
            if (nextEnvIds.has(id)) continue
            s.envs.delete(id)
            await this.release(rt)
        }
        for (const id of s.unavailable.keys()) if (!nextEnvIds.has(id)) s.unavailable.delete(id)

        for (const env of next.environments) {
            const rt = s.envs.get(env.id)
            if (!rt) {
                if (!s.unavailable.has(env.id)) {
                    const created = this.createEnvRuntime(s, env)
                    this.emit({ type: 'connection', environmentId: env.id, connection: this.getConnection(s, env) })
                    if (created) for (const d of getAttachedDevices(next, nextLines, env.id)) this.emitDevice(s, d.id)
                }
                continue
            }
            await rt.applyEnvironment(env)
            await rt.applyDevices(getAttachedDevices(prev, prevLines, env.id), getAttachedDevices(next, nextLines, env.id))
        }

        // Отключённые от ПК: состояние «вне линии», прочитанные значения неактуальны
        for (const d of next.devices) {
            if (nextLines.has(d.id)) continue
            if (prevLines.has(d.id)) this.emit({ type: 'values', deviceId: d.id, values: {}, errors: {}, reset: true })
            this.emitDevice(s, d.id)
        }
    }

    private createEnvRuntime(s: OpenState, env: ProjectEnvironment): EnvironmentRuntime | null {
        try {
            const rt = new EnvironmentRuntime(
                env,
                getAttachedDevices(s.project, s.lines, env.id),
                {
                    emit: (event) => this.emit(event),
                    // В имитации прочитанное в проект не попадает — сохранять нечего
                    onConfigValueChanged: () => {
                        if (!s.simulation) this.markDirty()
                    },
                    project: () => ({ projectId: s.project.meta.projectId, projectName: s.project.meta.name }),
                },
                (key) => (key ? s.profiles.get(key) ?? null : null),
                s.simulation?.links(env.id)
            )
            s.envs.set(env.id, rt)
            return rt
        } catch (e) {
            // Протокол без драйвера: линия рисуется, но не опрашивается
            if (!isAppError(e) || e.code !== 'protocol-unsupported') throw e
            s.unavailable.set(env.id, e.message)
            return null
        }
    }

    private async connectAll(s: OpenState): Promise<void> {
        for (const rt of s.envs.values()) await this.connectLine(rt)
    }

    private async connectLine(rt: EnvironmentRuntime): Promise<void> {
        await rt.connect().catch((e) => log.warn(`Линия ${describeLink(rt.env.link)} не подключена: ${(e as Error).message}`))
    }

    private async release(rt: EnvironmentRuntime): Promise<void> {
        await rt.disconnect().catch((e) => log.warn(`Ошибка отключения: ${(e as Error).message}`))
        await rt.dispose().catch((e) => log.warn(`Ошибка освобождения ресурсов: ${(e as Error).message}`))
    }

    private async syncProfiles(s: OpenState, project: Project): Promise<void> {
        let changed = false
        const missing: string[] = []
        for (const key of getUsedProfileKeys(project)) {
            if (s.profiles.has(key)) continue
            const p = await profileRegistry.getOrLoad(key)
            if (p) {
                s.profiles.set(key, p)
                changed = true
            } else {
                missing.push(key)
            }
        }
        if (changed || JSON.stringify(missing) !== JSON.stringify(s.missing)) {
            s.missing = missing
            this.emit({ type: 'profiles', profiles: Object.fromEntries(s.profiles), missingProfiles: missing })
        }
    }

    /** Последнее устройство цепочки линии (или сам порт ПК, если линия пуста). */
    private findLineTail(s: OpenState, environmentId: string): string {
        const onLine = s.project.devices.filter((d) => s.lines.get(d.id) === environmentId)
        return onLine.at(-1)?.id ?? environmentId
    }

    private findDeviceByAddress(environmentId: string, address: DeviceAddress): string | null {
        const s = this.state
        const env = s?.project.environments.find((e) => e.id === environmentId)
        if (!s || !env) return null
        const key = getDeviceAddressKey(address, env)
        return (
            getAttachedDevices(s.project, s.lines, environmentId).find((d) => getDeviceAddressKey(d.address, env) === key)
                ?.id ?? null
        )
    }

    private markDirty(): void {
        const s = this.state
        if (!s || s.dirty) return
        s.dirty = true
        this.emit({ type: 'project', project: s.project, fileName: s.fileName, dirty: true })
    }

    private getConnection(s: OpenState, env: ProjectEnvironment): ConnectionInfo {
        const rt = s.envs.get(env.id)
        if (rt) return rt.getConnection()
        return {
            state: 'error',
            error: s.unavailable.get(env.id) ?? null,
            description: describeLink(env.link),
            endpoints: [],
            enabled: false,
            scanning: false,
            available: false,
        }
    }

    /** Состояние устройства вне линии: опроса нет, известен только профиль. */
    private getDetachedState(s: OpenState, d: ProjectDevice): DeviceLiveState {
        const profile = d.profileRef ? s.profiles.get(d.profileRef) ?? null : null
        return {
            link: 'unknown',
            run: 'unknown',
            fault: false,
            writing: null,
            lastWrite: null,
            hasStatus: profile?.status !== undefined,
            profileState: d.profileRef === null ? 'none' : profile ? 'ok' : 'missing',
            lastError: null,
            lastSeenAt: d.lastSeenAt ?? null,
        }
    }

    private emitDevice(s: OpenState, deviceId: string): void {
        const dev = this.findDeviceRuntime(s, deviceId)
        const d = s.project.devices.find((x) => x.id === deviceId)
        if (!d) return
        this.emit({ type: 'device', deviceId, state: dev ? dev.getState() : this.getDetachedState(s, d) })
    }

    private snapshot(): RuntimeSnapshot {
        const s = this.require()
        const connections: Record<string, ConnectionInfo> = {}
        for (const env of s.project.environments) connections[env.id] = this.getConnection(s, env)

        const devices: Record<string, DeviceLiveState> = {}
        const values: Record<string, Record<string, LiveValue>> = {}
        const diagnostics: Record<string, Record<string, LinkStatsSnapshot>> = {}
        let watch: WatchTarget | null = null
        for (const rt of s.envs.values()) {
            Object.assign(devices, rt.getDeviceStates())
            Object.assign(values, rt.getValues())
            diagnostics[rt.env.id] = rt.getDiagnostics()
            watch ??= rt.watch
        }
        for (const d of s.project.devices) devices[d.id] ??= this.getDetachedState(s, d)

        return {
            project: s.project,
            fileName: s.fileName,
            dirty: s.dirty,
            profiles: Object.fromEntries(s.profiles),
            missingProfiles: [...s.missing],
            connections,
            devices,
            values,
            watch,
            pendingLinkPatch: s.pendingLinkPatch,
            simulation: s.simulation && { written: s.simulation.written },
            history: { undo: s.undo.length, redo: s.redo.length },
            diagnostics,
            seq: this.seq,
        }
    }

    private emitSimulation(simulation: ProjectSimulation): void {
        const state: SimulationState = { written: simulation.written }
        this.emit({ type: 'simulation', simulation: state })
    }

    private emitHistory(s: OpenState): void {
        this.emit({ type: 'history', history: { undo: s.undo.length, redo: s.redo.length } })
    }

    private emit(event: RuntimeEvent): void {
        this.listeners.emit({ ...event, seq: ++this.seq })
    }

    /** Открыт, но окна нет (окно закрылось, не успев подписаться) — линии не держат порты вечно. */
    private idleIfUnwatched(): void {
        if (this.subscribers === 0) this.scheduleIdle()
    }

    private scheduleIdle(): void {
        this.clearIdle()
        this.idleTimer = setTimeout(() => {
            this.idleTimer = null
            void this.exclusive(async () => {
                const envs = Array.from(this.state?.envs.values() ?? [])
                if (this.subscribers > 0 || !envs.some((rt) => rt.enabled)) return
                for (const rt of envs) await rt.disconnect()
                this.idleDisconnected = true
                log.info('Нет открытых вкладок — оборудование отключено')
            })
        }, IDLE_DISCONNECT_MS)
    }

    private clearIdle(): void {
        if (this.idleTimer) clearTimeout(this.idleTimer)
        this.idleTimer = null
    }
}

// =============================================================================
// ОТКРЫТЫЕ ПРОЕКТЫ И ЗАВЕРШЕНИЕ ПРОЦЕССА
// =============================================================================

/**
 * Несколько проектов открыты одновременно: у каждого свой рантайм, линии и подписчики.
 * Рантайм без открытого проекта живёт, только пока на него подписан поток (ждёт открытия).
 */
class ProjectRuntimeRegistry {
    private readonly runtimes = new Map<string, ProjectRuntimeImpl>()

    private entry(projectId: string): ProjectRuntimeImpl {
        let rt = this.runtimes.get(projectId)
        if (!rt) {
            rt = new ProjectRuntimeImpl()
            this.runtimes.set(projectId, rt)
        }
        return rt
    }

    private prune(projectId: string, rt: ProjectRuntimeImpl): void {
        if (this.runtimes.get(projectId) === rt && !rt.isOpen() && rt.subscriberCount === 0) this.runtimes.delete(projectId)
    }

    /** Уже открытый — текущее состояние (несохранённое не теряется); другие открытые проекты не трогаются. */
    async open(projectId: string): Promise<RuntimeSnapshot> {
        const rt = this.entry(projectId)
        try {
            return await rt.open(projectId)
        } finally {
            this.prune(projectId, rt)
        }
    }

    get(projectId: string): ProjectRuntimeImpl | null {
        const rt = this.runtimes.get(projectId)
        return rt?.isOpen() ? rt : null
    }

    require(projectId: string): ProjectRuntimeImpl {
        const rt = this.get(projectId)
        if (!rt) throw new AppError('no-project-open', 'Проект не открыт', { projectId })
        return rt
    }

    isOpen(projectId: string): boolean {
        return this.get(projectId) !== null
    }

    /** Первое событие — snapshot (или closed, если проект ещё не открыт), дальше изменения. */
    subscribe(projectId: string, listener: (event: SequencedEvent) => void): () => void {
        const rt = this.entry(projectId)
        const snapshot = rt.getSnapshot()
        listener(snapshot ? { type: 'snapshot', snapshot } : { type: 'closed' })
        const unsubscribe = rt.subscribe(listener)
        return () => {
            unsubscribe()
            this.prune(projectId, rt)
        }
    }

    async close(projectId: string): Promise<void> {
        const rt = this.runtimes.get(projectId)
        if (!rt) return
        await rt.close()
        this.prune(projectId, rt)
    }

    async closeAll(): Promise<void> {
        for (const [projectId, rt] of Array.from(this.runtimes)) {
            await rt.close().catch((e) => log.warn(`Ошибка закрытия проекта: ${(e as Error).message}`))
            this.prune(projectId, rt)
        }
    }

    list(): OpenProjectSummary[] {
        return Array.from(this.runtimes.values()).flatMap((rt) => rt.getSummary() ?? [])
    }

    /** Снимки всех открытых проектов: какие профили и порты заняты. */
    snapshots(): RuntimeSnapshot[] {
        return Array.from(this.runtimes.values()).flatMap((rt) => rt.getSnapshot() ?? [])
    }
}

const REGISTRY_KEY = Symbol.for('field-forge.projectRuntimes')
const g = globalThis as unknown as { [REGISTRY_KEY]?: ProjectRuntimeRegistry }

export const projectRuntimes: ProjectRuntimeRegistry = g[REGISTRY_KEY] ?? (g[REGISTRY_KEY] = new ProjectRuntimeRegistry())

onShutdown('projects', () => projectRuntimes.closeAll())

export type ProjectRuntime = ProjectRuntimeImpl
