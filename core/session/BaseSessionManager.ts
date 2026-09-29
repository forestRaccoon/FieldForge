import {
    type Project,
    type Profile,
    type ProjectDevice,
    type ByteOrder,
    type Address,
} from '@core/models'
import { ModbusClient } from '@core/modbus'
import { DeviceSession, RunStatusPoller } from '@core/device'
import { profileRegistry } from '@core/profiles'
import type { ITransport } from '@core/transport'
import { createLogger } from '@core/utils/logger'
import type {
    ISessionManager,
    OpenSessionOptions,
    DeviceRuntimeState,
    ConnectionState,
} from './ISessionManager'
import { identifyDevice, type IdentificationResult } from '@core/scanner'

const log = createLogger('SessionManager')

// =============================================================================
// ХЕЛПЕРЫ
// =============================================================================

/**
 * Сравнивает два адреса устройства.
 * Для RTU — по slaveId. Для TCP — по ip + unitId.
 */
function addressesEqual(a: Address, b: Address): boolean {
    if ('slaveId' in a && 'slaveId' in b) {
        return a.slaveId === b.slaveId
    }
    if ('ip' in a && 'ip' in b) {
        return a.ip === b.ip && a.unitId === b.unitId
    }
    return false
}

// =============================================================================
// БАЗОВЫЙ КЛАСС
// =============================================================================

export abstract class BaseSessionManager implements ISessionManager {
    protected projectFileName: string | null = null
    protected project: Project | null = null
    protected profiles: Record<string, Profile> = {}
    protected connectionState: ConnectionState = 'disconnected'
    protected deviceStates: Map<string, DeviceRuntimeState> = new Map()

    private statusListeners: Set<
        (deviceId: string, status: import('@core/device').RunStatusSnapshot) => void
    > = new Set()

    // ===========================================================================
    // АБСТРАКТНЫЕ
    // ===========================================================================

    protected abstract openTransports(): Promise<void>
    protected abstract closeTransports(): Promise<void>
    protected abstract getTransportForDevice(
        device: ProjectDevice
    ): Promise<ITransport>

    abstract getTransportDescription(): string | null
    abstract getTransport(): ITransport | null

    // ===========================================================================
    // ОТКРЫТИЕ / ЗАКРЫТИЕ
    // ===========================================================================

    async open(options: OpenSessionOptions): Promise<void> {
        await this.close()

        this.projectFileName = options.projectFileName
        this.project = options.project
        this.profiles = options.profiles
        this.connectionState = 'connecting'

        log.info(`Открытие сессии: ${options.projectFileName}`)

        try {
            await this.openTransports()
            this.connectionState = 'connected'
            log.info(`Соединение открыто: ${this.getTransportDescription()}`)
        } catch (e) {
            this.connectionState = 'error'
            log.error(`Не удалось открыть соединение: ${(e as Error).message}`)
            return
        }

        await this.createDeviceSessions()
    }

    async close(): Promise<void> {
        if (!this.project) return

        log.info('Закрытие сессии')

        for (const state of this.deviceStates.values()) {
            state.poller?.stop()
        }

        await this.closeTransports()

        this.projectFileName = null
        this.project = null
        this.profiles = {}
        this.connectionState = 'disconnected'
        this.deviceStates.clear()
    }

    async reconnect(): Promise<void> {
        if (!this.project || !this.projectFileName) {
            throw new Error('Нет открытого проекта')
        }

        const options: OpenSessionOptions = {
            projectFileName: this.projectFileName,
            project: this.project,
            profiles: this.profiles,
        }

        log.info('Переподключение')
        await this.open(options)
    }

    // ===========================================================================
    // ОБНОВЛЕНИЕ ПРОЕКТА
    // ===========================================================================

    async refreshProject(
        project: Project,
        profiles: Record<string, Profile>
    ): Promise<void> {
        this.project = project
        this.profiles = profiles

        // 1. Убираем сессии для удалённых устройств
        const currentIds = new Set(project.devices.map((d) => d.id))
        for (const [id, state] of Array.from(this.deviceStates.entries())) {
            if (!currentIds.has(id)) {
                state.poller?.stop()
                this.deviceStates.delete(id)
                log.debug(`Удалена сессия удалённого устройства: ${id}`)
            }
        }

        // 2. Создаём сессии для новых identified-устройств
        for (const device of project.devices) {
            if (!device.enabled) continue
            if (device.status !== 'identified') continue

            const existing = this.deviceStates.get(device.id)
            if (existing) {
                // Если адрес изменился — пересоздаём сессию
                if (!addressesEqual(existing.address, device.address)) {
                    log.info(
                        `Адрес устройства ${device.name} изменился — пересоздаю сессию`
                    )
                    existing.poller?.stop()
                    this.deviceStates.delete(device.id)
                } else {
                    continue
                }
            }

            try {
                await this.createDeviceSession(device)
            } catch (e) {
                log.warn(
                    `Не удалось создать сессию для ${device.name}: ${(e as Error).message}`
                )
            }
        }
    }

    /**
     * Используется когда пользователь добавил устройство или изменил его
     * адрес в UI, но проект ещё не сохранён на диск.
     *
     * Логика:
     *   - если сессии нет → создаём
     *   - если сессия есть и адрес совпадает → ничего
     *   - если сессия есть и адрес отличается → пересоздаём
     */
    async ensureDeviceSessionFromFrontend(device: ProjectDevice): Promise<void> {
        if (device.status !== 'identified') {
            throw new Error(`Устройство не опознано: ${device.id}`)
        }
        if (!device.profileRef) {
            throw new Error(`У устройства нет профиля: ${device.id}`)
        }

        const existing = this.deviceStates.get(device.id)

        // Сессия уже есть
        if (existing) {
            if (addressesEqual(existing.address, device.address)) {
                // Адрес совпадает — ничего не делаем
                return
            }

            // Адрес изменился — пересоздаём
            log.info(
                `Адрес устройства ${device.id} изменился (${JSON.stringify(
                    existing.address
                )} → ${JSON.stringify(device.address)}), пересоздаю сессию`
            )
            existing.poller?.stop()
            this.deviceStates.delete(device.id)
        }

        // Подтягиваем профиль из реестра (профиль мог не быть в сессии)
        await profileRegistry.ensureLoaded()
        const profile = await profileRegistry.getByKey(device.profileRef)
        if (!profile) {
            throw new Error(`Профиль не найден в каталоге: ${device.profileRef}`)
        }

        // Регистрируем профиль в сессии, чтобы createDeviceSession его нашёл
        this.profiles = { ...this.profiles, [device.profileRef]: profile }

        await this.createDeviceSession(device)
    }

    // ===========================================================================
    // СОСТОЯНИЕ
    // ===========================================================================

    isOpen(): boolean {
        return this.project !== null
    }

    getProjectFileName(): string | null {
        return this.projectFileName
    }

    getProject(): Project | null {
        return this.project
    }

    getProfiles(): Record<string, Profile> {
        return this.profiles
    }

    getConnectionState(): ConnectionState {
        return this.connectionState
    }

    getDeviceState(deviceId: string): DeviceRuntimeState | null {
        return this.deviceStates.get(deviceId) ?? null
    }

    async getDeviceSession(deviceId: string): Promise<DeviceSession> {
        const existing = this.deviceStates.get(deviceId)
        if (existing) return existing.session

        if (!this.project) {
            throw new Error('Проект не открыт')
        }

        const device = this.project.devices.find((d) => d.id === deviceId)
        if (device) {
            await this.createDeviceSession(device)
        }

        const created = this.deviceStates.get(deviceId)
        if (!created) {
            throw new Error(`Не удалось создать сессию устройства: ${deviceId}`)
        }
        return created.session
    }

    getAllStatuses(): Array<{
        deviceId: string
        status: import('@core/device').RunStatusSnapshot
    }> {
        const result: Array<{
            deviceId: string
            status: import('@core/device').RunStatusSnapshot
        }> = []
        for (const state of this.deviceStates.values()) {
            if (state.lastStatus) {
                result.push({ deviceId: state.deviceId, status: state.lastStatus })
            }
        }
        return result
    }

    subscribeToStatuses(
        listener: (deviceId: string, status: import('@core/device').RunStatusSnapshot) => void
    ): () => void {
        this.statusListeners.add(listener)
        return () => {
            this.statusListeners.delete(listener)
        }
    }

    // ===========================================================================
    // СОЗДАНИЕ СЕССИЙ
    // ===========================================================================

    protected async createDeviceSessions(): Promise<void> {
        if (!this.project) return

        for (const device of this.project.devices) {
            if (!device.enabled) continue
            if (device.status === 'unknown') continue

            try {
                await this.createDeviceSession(device)
            } catch (e) {
                log.error(
                    `Не удалось создать сессию для устройства ${device.id}: ${(e as Error).message}`
                )
            }
        }
    }

    protected async createDeviceSession(device: ProjectDevice): Promise<void> {
        if (device.status !== 'identified') return
        if (!this.project) return
        if (this.deviceStates.has(device.id)) return

        const profile = this.profiles[device.profileRef]
        if (!profile) {
            log.warn(`Профиль не найден для устройства ${device.id}: ${device.profileRef}`)
            return
        }

        const transport = await this.getTransportForDevice(device)

        const slaveId =
            'slaveId' in device.address ? device.address.slaveId : device.address.unitId

        const env = this.project.environment
        const timeout = env.type === 'rtu' ? env.rtu.timeout : env.tcp.timeout
        const retries = env.type === 'rtu' ? env.rtu.retries : 0
        const maxReadRegisters =
            env.type === 'rtu' ? env.rtu.maxReadRegisters : env.tcp.maxReadRegisters

        const client = new ModbusClient(transport, {
            slaveId,
            timeout,
            retries,
            protocol: env.type,
        })

        const byteOrder: ByteOrder = device.byteOrder ?? profile.defaults.byteOrder
        const session = new DeviceSession(client, profile, byteOrder, {
            maxReadRegisters,
        })

        let poller: RunStatusPoller | null = null
        if (profile.status) {
            poller = new RunStatusPoller(session, profile)
            poller.subscribe((snapshot) => {
                const state = this.deviceStates.get(device.id)
                if (state) {
                    state.lastStatus = snapshot
                }
                this.notifyStatusListeners(device.id, snapshot)
            })
            poller.start()
        }

        this.deviceStates.set(device.id, {
            deviceId: device.id,
            session,
            poller,
            lastStatus: poller ? poller.getSnapshot() : null,
            address: device.address,
        })

        log.info(
            `Создана сессия: ${device.name} (${device.id}), slaveId=${slaveId}, maxReadRegisters=${maxReadRegisters}`
        )
    }
    // ===========================================================================
    // РАЗОВАЯ ИДЕНТИФИКАЦИЯ
    // ===========================================================================

    /**
     * Разово опрашивает устройство для идентификации, не создавая
     * долгоживущую сессию.
     *
     * Для RTU использует уже открытый общий транспорт.
     * Для TCP создаёт временный TcpTransport и закрывает его после опроса.
     */
    async identifyDeviceOnce(
        device: ProjectDevice
    ): Promise<IdentificationResult> {
        if (!this.project) {
            throw new Error('Проект не открыт')
        }

        const env = this.project.environment
        const isRtu = env.type === 'rtu'

        let transport: ITransport
        let shouldClose = false

        if (isRtu) {
            // Переиспользуем общий транспорт RTU-шины
            const existing = this.getTransport()
            if (!existing || !existing.isOpen()) {
                throw new Error('Транспорт RTU не открыт')
            }
            transport = existing
        } else {
            // TCP: временное соединение к IP устройства
            if (!('ip' in device.address)) {
                throw new Error('Адрес устройства не является TCP')
            }
            const { TcpTransport } = await import('@core/transport')
            const tcp = new TcpTransport({
                host: device.address.ip,
                port: env.tcp.port,
                connectTimeout: env.tcp.timeout,
            })
            await tcp.open()
            transport = tcp
            shouldClose = true
        }

        try {
            const slaveId =
                'slaveId' in device.address
                    ? device.address.slaveId
                    : device.address.unitId

            const timeout = env.type === 'rtu' ? env.rtu.timeout : env.tcp.timeout
            const retries = env.type === 'rtu' ? env.rtu.retries : 0

            const client = new ModbusClient(transport, {
                slaveId,
                timeout,
                retries,
                protocol: env.type,
            })

            return await identifyDevice(client, {
                swapBytes: false,
                swapWords: false,
            })
        } finally {
            if (shouldClose) {
                await transport.close().catch(() => {})
            }
        }
    }
    // ===========================================================================
    // УВЕДОМЛЕНИЯ
    // ===========================================================================

    private notifyStatusListeners(
        deviceId: string,
        status: import('@core/device').RunStatusSnapshot
    ): void {
        for (const listener of this.statusListeners) {
            try {
                listener(deviceId, status)
            } catch (e) {
                log.error('Ошибка в подписчике статуса', e)
            }
        }
    }
}