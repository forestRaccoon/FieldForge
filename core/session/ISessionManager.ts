import type {
    Project,
    Profile,
} from '@core/models'
import type { DeviceSession, RunStatusPoller, RunStatusSnapshot } from '@core/device'
import type { ITransport } from '@core/transport'

// =============================================================================
// ТИПЫ
// =============================================================================

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface DeviceRuntimeState {
    /** Device ID из проекта. */
    deviceId: string
    /** Сессия с устройством. */
    session: DeviceSession
    /** Поллер статуса (может быть null, если в профиле нет status). */
    poller: RunStatusPoller | null
    /** Последний известный снимок статуса. */
    lastStatus: RunStatusSnapshot | null
}

export interface OpenSessionOptions {
    projectFileName: string
    project: Project
    profiles: Record<string, Profile>
}

/**
 * Общий интерфейс менеджера сессии.
 * Реализации различаются способом управления транспортом:
 *   - RtuSessionManager — один COM-порт на всё окружение
 *   - TcpSessionManager — своё TCP-соединение на каждое устройство
 */
export interface ISessionManager {
    // ===========================================================================
    // ОТКРЫТИЕ / ЗАКРЫТИЕ
    // ===========================================================================

    /**
     * Открывает сессию для проекта.
     * Если открыт другой проект — закрывает его перед открытием нового.
     */
    open(options: OpenSessionOptions): Promise<void>

    /**
     * Закрывает текущую сессию.
     * Останавливает поллеры, закрывает транспорты, очищает состояние.
     */
    close(): Promise<void>

    /**
     * Переподключение: закрывает транспорты и открывает заново,
     * пересоздаёт сессии устройств и поллеры.
     */
    reconnect(): Promise<void>

    // ===========================================================================
    // СОСТОЯНИЕ
    // ===========================================================================

    isOpen(): boolean
    getProjectFileName(): string | null
    getProject(): Project | null
    getProfiles(): Record<string, Profile>
    getConnectionState(): ConnectionState
    getTransportDescription(): string | null

    /**
     * Возвращает транспорт окружения.
     *   - RTU: единственный COM-транспорт
     *   - TCP: null, потому что нет общего транспорта — каждое устройство своё
     *
     * Используется сканером для RTU-сканирования.
     */
    getTransport(): ITransport | null

    // ===========================================================================
    // УСТРОЙСТВА
    // ===========================================================================

    getDeviceState(deviceId: string): DeviceRuntimeState | null
    getDeviceSession(deviceId: string): DeviceSession
    getAllStatuses(): Array<{ deviceId: string; status: RunStatusSnapshot }>

    // ===========================================================================
    // ПОДПИСКА
    // ===========================================================================

    /**
     * Подписка на изменения статуса устройств.
     * Возвращает функцию отписки.
     */
    subscribeToStatuses(
        listener: (deviceId: string, status: RunStatusSnapshot) => void
    ): () => void
}