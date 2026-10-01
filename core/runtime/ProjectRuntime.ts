import { randomUUID } from 'node:crypto'
import {
    AppError,
    ProjectSchema,
    SECTION_NAMES,
    formatDeviceAddress,
    formatZodIssues,
    getDeviceAddressKey,
    getPrimaryEnvironment,
    getUsedProfileKeys,
    isReadable,
    isRtuDeviceAddress,
    profileSupportsEnvironment,
    type DeviceAddress,
    type DiscoveryMethod,
    type ErrorPayload,
    type ParameterValue,
    type Profile,
    type ProfileParameter,
    type Project,
    type ProjectDevice,
} from '@core/models'
import { identifyModbusDevice, pickAutoAssign } from '@core/identification'
import { profileRegistry } from '@core/profiles'
import { loadProjectById, resolveProjectProfiles, writeProjectFile } from '@core/projects'
import type { ScanFound, ScanProgress } from '@core/scanner'
import { buildConfigurationSnapshot } from '@core/values'
import { Listeners } from '@core/utils/listeners'
import { createLogger } from '@core/utils/logger'
import type { DeviceRuntime } from './DeviceRuntime'
import { EnvironmentRuntime, notConnectedError } from './EnvironmentRuntime'
import { toErrorPayload } from './errors'
import {
    AddDeviceRequestSchema,
    ByteOrderRequestSchema,
    DevicePatchSchema,
    MetaPatchSchema,
    ReadRequestSchema,
    ScanRequestSchema,
    type ConnectionChange,
    type IdentifyResponse,
    type ReadResponse,
    type RuntimeEvent,
    type RuntimeSnapshot,
    type ScanResultItem,
    type WatchTarget,
    type WriteKeyResult,
    type WriteResponse,
} from './types'
import { prepareWrites } from './write'

const log = createLogger('ProjectRuntime')

/** Через сколько после ухода последнего подписчика отключать оборудование. */
const IDLE_DISCONNECT_MS = 10_000

interface OpenState {
    project: Project
    fileName: string
    dirty: boolean
    profiles: Map<string, Profile>
    missing: string[]
    env: EnvironmentRuntime
}

export interface ScanRuntimeCallbacks {
    onProgress?: (progress: ScanProgress) => void
    onFound?: (item: ScanResultItem) => void
}

/**
 * Открытый проект — единственный источник правды.
 * Клиент присылает команды, сервер применяет их и рассылает события.
 */
class ProjectRuntimeImpl {
    private state: OpenState | null = null
    private readonly listeners = new Listeners<RuntimeEvent>()
    private subscribers = 0
    private idleTimer: ReturnType<typeof setTimeout> | null = null
    private idleDisconnected = false
    private lock: Promise<unknown> = Promise.resolve()

    // ===========================================================================
    // ОТКРЫТИЕ И ЗАКРЫТИЕ
    // ===========================================================================

    /** Тот же проект — возвращает текущее состояние (несохранённые изменения не теряются). */
    open(projectId: string): Promise<RuntimeSnapshot> {
        return this.exclusive(async () => {
            if (this.state?.project.meta.projectId === projectId) {
                this.idleDisconnected = false
                await this.state.env.connect()
                return this.snapshot()
            }

            await this.closeInternal()

            const { project, fileName } = await loadProjectById(projectId)
            const { profiles, missing } = await resolveProjectProfiles(project)
            const env = new EnvironmentRuntime(
                getPrimaryEnvironment(project),
                project.devices,
                {
                    emit: (event) => this.emit(event),
                    onConfigValueChanged: () => this.markDirty(),
                },
                (key) => (key ? profiles.get(key) ?? null : null)
            )

            this.state = { project, fileName, dirty: false, profiles, missing, env }
            this.idleDisconnected = false
            await env.connect()

            log.info(`Открыт проект ${project.meta.name}: ${project.devices.length} устройств`)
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
        await s.env.disconnect().catch((e) => log.warn(`Ошибка отключения: ${(e as Error).message}`))
        await s.env.dispose().catch((e) => log.warn(`Ошибка освобождения ресурсов: ${(e as Error).message}`))
        this.emit({ type: 'closed' })
        log.info(`Закрыт проект ${s.project.meta.name}`)
    }

    getSnapshot(): RuntimeSnapshot | null {
        return this.state ? this.snapshot() : null
    }

    /** Для API: projectId из URL должен совпадать с открытым проектом. */
    requireProject(projectId?: string): RuntimeSnapshot {
        const s = this.require()
        if (projectId && s.project.meta.projectId !== projectId) {
            throw new AppError('project-mismatch', 'Открыт другой проект', { projectId })
        }
        return this.snapshot()
    }

    // ===========================================================================
    // СВЯЗЬ
    // ===========================================================================

    connect(): Promise<void> {
        return this.exclusive(async () => {
            this.idleDisconnected = false
            await this.require().env.connect()
        })
    }

    disconnect(): Promise<void> {
        return this.exclusive(async () => {
            this.idleDisconnected = false
            await this.require().env.disconnect()
        })
    }

    // ===========================================================================
    // СОХРАНЕНИЕ
    // ===========================================================================

    /** В файл: значения configuration (прочитанные в сессии или прежние), отличающиеся от default. */
    save(): Promise<{ fileName: string }> {
        return this.exclusive(async () => {
            const s = this.require()
            const devices = s.project.devices.map((d) => {
                const dev = s.env.getDevice(d.id)
                const profile = d.profileRef ? s.profiles.get(d.profileRef) ?? null : null
                const values =
                    profile && dev?.profileState === 'ok'
                        ? buildConfigurationSnapshot(profile, d.values, dev.getLiveConfigValues())
                        : d.values
                const seen = dev?.getLastSeenAt() ?? d.lastSeenAt
                return { ...d, values, ...(seen ? { lastSeenAt: seen } : {}) }
            })

            const prev = s.project
            const { project, fileName } = await writeProjectFile(
                { ...s.project, meta: { ...s.project.meta, modifiedAt: new Date().toISOString() }, devices },
                { previousFileName: s.fileName }
            )

            s.project = project
            s.fileName = fileName
            s.dirty = false
            await s.env.applyDevices(prev.devices, project.devices)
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

    /** input — окружение целиком без id; вид окружения сменить нельзя (адреса устройств не подойдут). */
    updateEnvironment(input: unknown): Promise<Project> {
        return this.exclusive(async () => {
            if (typeof input !== 'object' || input === null || Array.isArray(input)) {
                throw new AppError('bad-request', 'Ожидаются настройки окружения')
            }
            const s = this.require()
            const current = getPrimaryEnvironment(s.project)
            return this.commit({ ...s.project, environments: [{ ...(input as Record<string, unknown>), id: current.id }] })
        })
    }

    addDevices(requests: unknown[]): Promise<string[]> {
        return this.exclusive(async () => {
            const s = this.require()
            const env = getPrimaryEnvironment(s.project)
            const now = new Date().toISOString()
            const added: ProjectDevice[] = []

            for (const raw of requests) {
                const req = AddDeviceRequestSchema.parse(raw)
                const profile = req.profileRef ? await this.loadProfileFor(req.profileRef) : null
                added.push({
                    id: randomUUID(),
                    name:
                        req.name ??
                        (profile ? `${profile.vendor} ${profile.model}` : `Device ${formatDeviceAddress(req.address, env)}`),
                    enabled: true,
                    environmentId: env.id,
                    address: req.address,
                    profileRef: req.profileRef,
                    discovery: { method: req.method, at: now },
                    values: {},
                    notes: '',
                })
            }

            await this.commit({ ...s.project, devices: [...s.project.devices, ...added] })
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
            return this.commit({ ...s.project, devices: s.project.devices.filter((d) => d.id !== deviceId) })
        })
    }

    /** Смена профиля сбрасывает сохранённые значения и переопределения порядка байт. */
    assignProfile(deviceId: string, key: string | null, method?: DiscoveryMethod): Promise<Project> {
        return this.exclusive(async () => {
            const s = this.require()
            const current = s.project.devices.find((d) => d.id === deviceId)
            if (!current) throw new AppError('device-not-found', 'Устройство не найдено', { deviceId })
            if (current.profileRef === key) return s.project

            if (key !== null) await this.loadProfileFor(key)
            const now = new Date().toISOString()
            return this.updateDevice(deviceId, (d) => {
                const { overrides: _removed, ...rest } = d
                return {
                    ...rest,
                    profileRef: key,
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
    // ОБМЕН С УСТРОЙСТВАМИ
    // ===========================================================================

    async read(deviceId: string, input: unknown, signal?: AbortSignal): Promise<ReadResponse> {
        const req = ReadRequestSchema.parse(input)
        const { env, dev } = this.requireActive(deviceId)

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

        const result = await dev.read(env.driver, parameters, { priority: 'user', signal })
        return { values: result.values, errors: { ...notFound, ...result.errors } }
    }

    /**
     * Запись с высшим приоритетом: авто-обновление и опрос статуса продолжаются,
     * запись выполняется после текущего запроса на шине.
     * После записи — перечитывание (кроме access "w").
     */
    async write(
        deviceId: string,
        values: Record<string, ParameterValue>,
        options: { force?: boolean; signal?: AbortSignal } = {}
    ): Promise<WriteResponse> {
        const { env, dev } = this.requireActive(deviceId)
        const { items, errors } = prepareWrites(dev, values, options.force ?? false)

        const results: Record<string, WriteKeyResult> = {}
        for (const [key, error] of Object.entries(errors)) results[key] = { ok: false, error }
        if (items.length === 0) return { results, connectionChanges: [] }

        const outcomes = await dev.write(env.driver, items, { priority: 'user', signal: options.signal })

        const written: ProfileParameter[] = []
        for (const item of items) {
            const key = item.parameter.key
            const outcome = outcomes.get(key)
            if (outcome?.ok) {
                results[key] = { ok: true }
                written.push(item.parameter)
            } else {
                results[key] = {
                    ok: false,
                    error: toErrorPayload(outcome && !outcome.ok ? outcome.error : new Error('Нет результата записи')),
                }
            }
        }

        // --- изменения связи ---
        const connectionChanges: ConnectionChange[] = []
        for (const p of written) {
            if (!p.connectionRole) continue
            const value = values[p.key]
            let applied = false
            if (p.connectionRole === 'modbus.slaveId' && typeof value === 'number') {
                applied = await this.applyUnitChange(deviceId, dev, value)
            }
            connectionChanges.push({ role: p.connectionRole, value, applied })
        }

        // --- перечитывание (по новому адресу, если он сменился) ---
        const verify = written.filter(isReadable)
        const current = this.state?.env.getDevice(deviceId)
        if (current && verify.length > 0) {
            try {
                const r = await current.read(env.driver, verify, { priority: 'user', signal: options.signal })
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

        return { results, connectionChanges }
    }

    /** Записан новый slaveId/unitId — адрес в проекте меняется, прочитанные значения сохраняются. */
    private async applyUnitChange(deviceId: string, dev: DeviceRuntime, unit: number): Promise<boolean> {
        const address = dev.device.address
        const next: DeviceAddress = isRtuDeviceAddress(address) ? { slaveId: unit } : { ...address, unitId: unit }
        if (JSON.stringify(next) === JSON.stringify(address)) return true

        dev.expectedAddress = next
        try {
            await this.exclusive(() => this.updateDevice(deviceId, (d) => ({ ...d, address: next })))
            return true
        } catch (e) {
            dev.expectedAddress = null
            log.warn(`Адрес устройства не обновлён: ${(e as Error).message}`)
            return false
        }
    }

    /** 0x2B → fingerprint. Единственная подходящая модель назначается сразу. */
    async identify(deviceId: string, signal?: AbortSignal): Promise<IdentifyResponse> {
        const s = this.require()
        if (!s.env.enabled) throw notConnectedError()
        const dev = s.env.requireDevice(deviceId)

        await profileRegistry.ensureLoaded()
        const identification = await identifyModbusDevice(s.env.driver, dev.device.address, profileRegistry.getAll(), {
            priority: 'user',
            signal,
        })

        const assigned = pickAutoAssign(identification.candidates)
        if (assigned && identification.method && assigned !== dev.device.profileRef) {
            await this.assignProfile(deviceId, assigned, identification.method)
        }
        return { identification, assigned }
    }

    async scan(input: unknown, signal: AbortSignal, callbacks: ScanRuntimeCallbacks = {}): Promise<ScanResultItem[]> {
        const request = ScanRequestSchema.parse(input ?? {})
        const s = this.require()
        await profileRegistry.ensureLoaded()

        const toItem = (found: ScanFound): ScanResultItem => ({
            ...found,
            existingDeviceId: this.findDeviceByAddress(found.address),
        })

        const found = await s.env.scan(profileRegistry.getAll(), request, signal, {
            onProgress: callbacks.onProgress,
            onFound: (f) => callbacks.onFound?.(toItem(f)),
        })
        return found.map(toItem)
    }

    setWatch(target: WatchTarget | null): void {
        if (target && !(SECTION_NAMES as readonly string[]).includes(target.section)) {
            throw new AppError('bad-request', `Неизвестная секция: ${target.section}`)
        }
        this.require().env.setWatch(target)
    }

    // ===========================================================================
    // ПОДПИСКА
    // ===========================================================================

    /**
     * Пока есть подписчики (вкладки с открытым потоком событий), связь держится.
     * После ухода последнего — отключение через IDLE_DISCONNECT_MS; вернувшийся подписчик подключает снова.
     */
    subscribe(listener: (event: RuntimeEvent) => void): () => void {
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

    private requireActive(deviceId: string): { env: EnvironmentRuntime; dev: DeviceRuntime } {
        const s = this.require()
        const dev = s.env.requireDevice(deviceId)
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
        if (!s.env.enabled) throw notConnectedError()
        return { env: s.env, dev }
    }

    private async loadProfileFor(key: string): Promise<Profile> {
        const s = this.require()
        const profile = await profileRegistry.getOrLoad(key)
        if (!profile) throw new AppError('profile-not-found', `Профиль ${key} не найден`, { key })
        const env = getPrimaryEnvironment(s.project)
        if (!profileSupportsEnvironment(profile, env)) {
            throw new AppError('protocol-unsupported', `Профиль ${key} не поддерживает ${env.kind}`, { key, kind: env.kind })
        }
        s.profiles.set(key, profile)
        return profile
    }

    private updateDevice(deviceId: string, fn: (d: ProjectDevice) => ProjectDevice): Promise<Project> {
        const s = this.require()
        const index = s.project.devices.findIndex((d) => d.id === deviceId)
        if (index < 0) throw new AppError('device-not-found', 'Устройство не найдено', { deviceId })
        const devices = [...s.project.devices]
        devices[index] = fn(devices[index])
        return this.commit({ ...s.project, devices })
    }

    /** Проверка схемой → профили → окружение → устройства → событие. */
    private async commit(next: unknown): Promise<Project> {
        const s = this.require()
        const parsed = ProjectSchema.safeParse(next)
        if (!parsed.success) {
            throw new AppError('schema', 'Изменение не прошло проверку', {}, formatZodIssues(parsed.error, next))
        }

        const project = parsed.data
        const prev = s.project
        s.project = project
        s.dirty = true

        await this.syncProfiles(s, project)
        await s.env.applyEnvironment(getPrimaryEnvironment(project))
        await s.env.applyDevices(prev.devices, project.devices)

        this.emit({ type: 'project', project, fileName: s.fileName, dirty: true })
        return project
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

    private findDeviceByAddress(address: DeviceAddress): string | null {
        const s = this.state
        if (!s) return null
        const env = getPrimaryEnvironment(s.project)
        const key = getDeviceAddressKey(address, env)
        return s.project.devices.find((d) => getDeviceAddressKey(d.address, env) === key)?.id ?? null
    }

    private markDirty(): void {
        const s = this.state
        if (!s || s.dirty) return
        s.dirty = true
        this.emit({ type: 'project', project: s.project, fileName: s.fileName, dirty: true })
    }

    private snapshot(): RuntimeSnapshot {
        const s = this.require()
        return {
            project: s.project,
            fileName: s.fileName,
            dirty: s.dirty,
            profiles: Object.fromEntries(s.profiles),
            missingProfiles: [...s.missing],
            connection: s.env.getConnection(),
            devices: s.env.getDeviceStates(),
            values: s.env.getValues(),
            watch: s.env.watch,
            scanning: s.env.scanning,
        }
    }

    private emit(event: RuntimeEvent): void {
        this.listeners.emit(event)
    }

    private scheduleIdle(): void {
        this.clearIdle()
        this.idleTimer = setTimeout(() => {
            this.idleTimer = null
            void this.exclusive(async () => {
                const env = this.state?.env
                if (this.subscribers > 0 || !env?.enabled) return
                await env.disconnect()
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
// СИНГЛТОН И ЗАВЕРШЕНИЕ ПРОЦЕССА
// =============================================================================

const RUNTIME_KEY = Symbol.for('field-forge.projectRuntime')
const SHUTDOWN_KEY = Symbol.for('field-forge.shutdownHook')
const g = globalThis as unknown as { [RUNTIME_KEY]?: ProjectRuntimeImpl; [SHUTDOWN_KEY]?: boolean }

export const projectRuntime: ProjectRuntimeImpl = g[RUNTIME_KEY] ?? (g[RUNTIME_KEY] = new ProjectRuntimeImpl())

/** Освобождаем COM-порт при остановке сервера (иначе на Windows он остаётся занятым). */
if (!g[SHUTDOWN_KEY]) {
    g[SHUTDOWN_KEY] = true
    const shutdown = () => {
        const timer = setTimeout(() => process.exit(0), 3000)
        void projectRuntime.close().finally(() => {
            clearTimeout(timer)
            process.exit(0)
        })
    }
    process.once('SIGINT', shutdown)
    process.once('SIGTERM', shutdown)
}

export type ProjectRuntime = ProjectRuntimeImpl