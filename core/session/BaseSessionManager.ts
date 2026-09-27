import {
    type Project,
    type Profile,
    type ProjectDevice,
    type ByteOrder,
} from '@core/models'
import { ModbusClient } from '@core/modbus'
import { DeviceSession, RunStatusPoller } from '@core/device'
import type { ITransport } from '@core/transport'
import { createLogger } from '@core/utils/logger'
import type {
    ISessionManager,
    OpenSessionOptions,
    DeviceRuntimeState,
    ConnectionState,
} from './ISessionManager'

const log = createLogger('SessionManager')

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
    // АБСТРАКТНЫЕ МЕТОДЫ (реализуются в наследниках)
    // ===========================================================================

    /**
     * Открывает транспорт(ы) для проекта. Вызывается из open().
     * Должен установить this.connectionState.
     */
    protected abstract openTransports(): Promise<void>

    /**
     * Закрывает все транспорты. Вызывается из close() и reconnect().
     */
    protected abstract closeTransports(): Promise<void>

    /**
     * Возвращает транспорт для конкретного устройства.
     * Для RTU — общий транспорт окружения.
     * Для TCP — отдельный транспорт на IP устройства.
     *
     * ВАЖНО: транспорт должен быть уже открыт (openTransports/открытие по месту).
     */
    protected abstract getTransportForDevice(device: ProjectDevice): Promise<import('@core/transport').ITransport>

    /**
     * Описание транспорта для логов и UI.
     */
    abstract getTransportDescription(): string | null
    /**
     * Возвращает транспорт окружения.
     *   - RTU: единственный COM-транспорт
     *   - TCP: null (у TCP нет общего транспорта)
     *
     * Используется сканером для RTU-сканирования.
     */
    abstract getTransport(): ITransport | null
    // ===========================================================================
    // ОТКРЫТИЕ И ЗАКРЫТИЕ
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
            // Не бросаем — работаем оффлайн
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
    // ЧТЕНИЕ СОСТОЯНИЯ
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

    getDeviceSession(deviceId: string): DeviceSession {
        const state = this.deviceStates.get(deviceId)
        if (!state) {
            throw new Error(`Сессия устройства не найдена: ${deviceId}`)
        }
        return state.session
    }

    getAllStatuses(): Array<{ deviceId: string; status: import('@core/device').RunStatusSnapshot }> {
        const result: Array<{ deviceId: string; status: import('@core/device').RunStatusSnapshot }> = []
        for (const state of this.deviceStates.values()) {
            if (state.lastStatus) {
                result.push({ deviceId: state.deviceId, status: state.lastStatus })
            }
        }
        return result
    }

    // ===========================================================================
    // ПОДПИСКА
    // ===========================================================================

    subscribeToStatuses(
        listener: (deviceId: string, status: import('@core/device').RunStatusSnapshot) => void
    ): () => void {
        this.statusListeners.add(listener)
        return () => {
            this.statusListeners.delete(listener)
        }
    }

    // ===========================================================================
    // СОЗДАНИЕ СЕССИЙ УСТРОЙСТВ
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

        const profile = this.profiles[device.profileRef]
        if (!profile) {
            log.warn(`Профиль не найден для устройства ${device.id}: ${device.profileRef}`)
            return
        }

        const transport = await this.getTransportForDevice(device)

        // Slave ID / Unit ID
        const slaveId = 'slaveId' in device.address
            ? device.address.slaveId
            : device.address.unitId

        const env = this.project.environment
        const timeout = env.type === 'rtu' ? env.rtu.timeout : env.tcp.timeout
        const retries = env.type === 'rtu' ? env.rtu.retries : 0

        const client = new ModbusClient(transport, {
            slaveId,
            timeout,
            retries,
            protocol: env.type,
        })

        const byteOrder: ByteOrder = device.byteOrder ?? profile.defaults.byteOrder
        const session = new DeviceSession(client, profile, byteOrder)

        // Поллер статуса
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
        })

        log.info(`Создана сессия для устройства: ${device.name} (${device.id})`)
    }

    // ===========================================================================
    // ВНУТРЕННЕЕ: УВЕДОМЛЕНИЯ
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