import { randomUUID } from 'node:crypto'
import {
    AppError,
    CONNECTION_ROLE_TARGET,
    PROTOCOL_INFO,
    ProjectSchema,
    SECTION_NAMES,
    applyAddressRole,
    formatDeviceAddress,
    formatZodIssues,
    getDeviceAddressKey,
    getLinkPatchForRole,
    getPrimaryEnvironment,
    getUsedProfileKeys,
    isReadable,
    parseDeviceAddress,
    profileSupportsEnvironment,
    type ConnectionRole,
    type DeviceAddress,
    type DiscoveryMethod,
    type ErrorPayload,
    type ParameterValue,
    type Profile,
    type ProfileParameter,
    type Project,
    type ProjectDevice,
} from '@core/models'
import { pickAutoAssign } from '@core/identification'
import { profileRegistry } from '@core/profiles'
import { loadProjectById, resolveProjectProfiles, writeProjectFile } from '@core/projects'
import type { ScanFound, ScanProgress } from '@core/protocols'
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
    type ConnectionChange,
    type IdentifyResponse,
    type LinkPatch,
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

/** Через сколько после закрытия последней вкладки отключать оборудование. */
const IDLE_DISCONNECT_MS = 10_000

interface OpenState {
    project: Project
    fileName: string
    dirty: boolean
    profiles: Map<string, Profile>
    missing: string[]
    env: EnvironmentRuntime
    pendingLinkPatch: LinkPatch | null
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

            this.state = { project, fileName, dirty: false, profiles, missing, env, pendingLinkPatch: null }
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

    /** projectId из запроса должен совпадать с открытым проектом. */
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

    /** input — окружение целиком без id. Вид окружения сменить нельзя: адреса устройств не подойдут. */
    updateEnvironment(input: unknown): Promise<Project> {
        return this.exclusive(async () => {
            if (typeof input !== 'object' || input === null || Array.isArray(input)) {
                throw new AppError('bad-request', 'Ожидаются настройки окружения')
            }
            const raw = input as Record<string, unknown>
            const s = this.require()
            const current = getPrimaryEnvironment(s.project)
            if (raw.kind !== current.kind) {
                throw new AppError('bad-request', 'Вид окружения изменить нельзя', { kind: String(raw.kind) })
            }
            const project = await this.commit({ ...s.project, environments: [{ ...raw, id: current.id }] })
            this.setPendingLinkPatch(s, null)
            return project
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
                if (!parseDeviceAddress(env.kind, req.address)) {
                    throw new AppError('bad-request', `Адрес не подходит для ${PROTOCOL_INFO[env.kind].label}`)
                }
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

    /** Смена профиля сбрасывает сохранённые значения и переопределения. */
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
    // ОТЛОЖЕННЫЕ НАСТРОЙКИ ШИНЫ
    // ===========================================================================

    /** Применить настройки шины, предложенные после записи параметра (скорость и т. п.). */
    applyPendingLinkPatch(): Promise<Project> {
        return this.exclusive(async () => {
            const s = this.require()
            const patch = s.pendingLinkPatch
            if (!patch) throw new AppError('bad-request', 'Нет отложенных изменений настроек шины')
            const env = getPrimaryEnvironment(s.project)
            const project = await this.commit({ ...s.project, environments: [{ ...env, link: { ...env.link, ...patch } }] })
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

        const result = await dev.read(parameters, { priority: 'user', signal })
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
        const { items, errors } = prepareWrites(dev, values, options.force ?? false)

        const results: Record<string, WriteKeyResult> = {}
        for (const [key, error] of Object.entries(errors)) results[key] = { ok: false, error }
        if (items.length === 0) return { results, connectionChanges: [] }

        const outcomes = await dev.write(items, { priority: 'user', signal: options.signal })

        const written: ProfileParameter[] = []
        for (const item of items) {
            const key = item.parameter.key
            const outcome = outcomes.get(key)
            if (outcome?.ok) {
                results[key] = { ok: true }
                written.push(item.parameter)
            } else {
                const error = outcome && !outcome.ok ? outcome.error : new Error('Нет результата записи')
                results[key] = { ok: false, error: toErrorPayload(error) }
            }
        }

        // --- роли подключения ---
        const connectionChanges: ConnectionChange[] = []
        let linkPatch: LinkPatch | null = null
        for (const p of written) {
            const role = p.connectionRole
            const value = values[p.key]
            if (!role || typeof value !== 'number') continue

            if (CONNECTION_ROLE_TARGET[role] === 'address') {
                const applied = await this.applyAddressChange(deviceId, role, value)
                connectionChanges.push({ role, value, target: 'address', applied })
            } else {
                const s = this.state
                const patch = s ? getLinkPatchForRole(getPrimaryEnvironment(s.project), role, value) : null
                if (patch) linkPatch = { ...(linkPatch ?? {}), ...patch }
                connectionChanges.push({ role, value, target: 'link', applied: false })
            }
        }
        if (linkPatch && this.state) this.setPendingLinkPatch(this.state, linkPatch)

        // --- перечитывание (по новому адресу, если он сменился) ---
        const verify = written.filter(isReadable)
        const current = this.state?.env.getDevice(deviceId)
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

        return { results, connectionChanges }
    }

    /** 0x2B → fingerprint (Modbus) / 0x1018 (CANopen) / Device (BACnet). Одна модель — назначается сразу. */
    async identify(deviceId: string, signal?: AbortSignal): Promise<IdentifyResponse> {
        const s = this.require()
        if (!s.env.enabled) throw notConnectedError()
        const dev = s.env.requireDevice(deviceId)

        await profileRegistry.ensureLoaded()
        const identification = await s.env.driver.identify(dev.device.address, profileRegistry.getAll(), {
            priority: 'user',
            signal,
        })

        const assigned = pickAutoAssign(identification.candidates, identification.scores)
        if (assigned && identification.method && assigned !== dev.device.profileRef) {
            await this.assignProfile(deviceId, assigned, identification.method)
        }
        return { identification, assigned }
    }

    /** Проверка параметров сканирования по схеме протокола (бросает ошибку до старта потока). */
    validateScanRequest(input: unknown): unknown {
        return this.require().env.validateScanRequest(input)
    }

    async scan(input: unknown, signal: AbortSignal, callbacks: ScanRuntimeCallbacks = {}): Promise<ScanResultItem[]> {
        const s = this.require()
        await profileRegistry.ensureLoaded()
        const request = s.env.validateScanRequest(input)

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
     * Пока есть подписчики (вкладки с потоком событий), связь держится.
     * После ухода последнего — отключение через IDLE_DISCONNECT_MS; вернувшийся подключает снова.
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

    /** Устройство готово к обмену: профиль есть и подходит, устройство включено, связь включена. */
    private requireActive(deviceId: string): DeviceRuntime {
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
        return dev
    }

    /** Записан параметр с ролью address — адрес в проекте меняется, прочитанные значения сохраняются. */
    private async applyAddressChange(deviceId: string, role: ConnectionRole, value: number): Promise<boolean> {
        const s = this.state
        const dev = s?.env.getDevice(deviceId)
        if (!s || !dev) return false

        const next: DeviceAddress | null = applyAddressRole(getPrimaryEnvironment(s.project), dev.device.address, role, value)
        if (!next) return false
        if (JSON.stringify(next) === JSON.stringify(dev.device.address)) return true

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

    private setPendingLinkPatch(s: OpenState, patch: LinkPatch | null): void {
        if (JSON.stringify(s.pendingLinkPatch) === JSON.stringify(patch)) return
        s.pendingLinkPatch = patch
        this.emit({ type: 'pendingLinkPatch', patch })
    }

    /** Только проверка. В карту профилей профиль кладёт syncProfiles — и рассылает событие браузеру. */
    private async loadProfileFor(key: string): Promise<Profile> {
        const s = this.require()
        const profile = await profileRegistry.getOrLoad(key)
        if (!profile) throw new AppError('profile-not-found', `Профиль ${key} не найден`, { key })
        const env = getPrimaryEnvironment(s.project)
        if (!profileSupportsEnvironment(profile, env)) {
            throw new AppError('protocol-unsupported', `Профиль ${key} не поддерживает ${PROTOCOL_INFO[env.kind].label}`, {
                key,
                kind: env.kind,
            })
        }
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
            pendingLinkPatch: s.pendingLinkPatch,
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