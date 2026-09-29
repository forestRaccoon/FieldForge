import type {
    Project,
    Profile,
    ProjectDevice,
    Address,
} from '@core/models'
import type { DeviceSession, RunStatusPoller, RunStatusSnapshot } from '@core/device'
import type { ITransport } from '@core/transport'

// =============================================================================
// ТИПЫ
// =============================================================================

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface DeviceRuntimeState {
    deviceId: string
    session: DeviceSession
    poller: RunStatusPoller | null
    lastStatus: RunStatusSnapshot | null

    /**
     * Адрес, по которому была создана сессия.
     * Нужен, чтобы понять, надо ли пересоздать сессию при смене адреса
     * (например, пользователь поменял slaveId через Fd.02 в профиле).
     */
    address: Address
}

export interface OpenSessionOptions {
    projectFileName: string
    project: Project
    profiles: Record<string, Profile>
}

export interface ISessionManager {
    open(options: OpenSessionOptions): Promise<void>
    close(): Promise<void>
    reconnect(): Promise<void>

    refreshProject(
        project: Project,
        profiles: Record<string, Profile>
    ): Promise<void>

    isOpen(): boolean
    getProjectFileName(): string | null
    getProject(): Project | null
    getProfiles(): Record<string, Profile>
    getConnectionState(): ConnectionState
    getTransportDescription(): string | null
    getTransport(): ITransport | null

    getDeviceState(deviceId: string): DeviceRuntimeState | null
    getDeviceSession(deviceId: string): Promise<DeviceSession>

    /**
     * Гарантирует сессию для устройства из фронта.
     * Если сессия уже есть, но адрес устройства изменился —
     * пересоздаёт сессию под новый адрес.
     */
    ensureDeviceSessionFromFrontend(device: ProjectDevice): Promise<void>

    getAllStatuses(): Array<{ deviceId: string; status: RunStatusSnapshot }>

    subscribeToStatuses(
        listener: (deviceId: string, status: RunStatusSnapshot) => void
    ): () => void
}