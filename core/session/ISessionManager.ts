import type {
    Project,
    Profile,
    ProjectDevice,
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
}

export interface OpenSessionOptions {
    projectFileName: string
    project: Project
    profiles: Record<string, Profile>
}

// =============================================================================
// ИНТЕРФЕЙС
// =============================================================================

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
     * Гарантирует, что для устройства есть сессия.
     * Принимает устройство напрямую от фронта — на случай, когда пользователь
     * добавил его в UI, но ещё не сохранил проект на диск.
     * Профиль подтягивается из реестра по `profileRef`.
     */
    ensureDeviceSessionFromFrontend(device: ProjectDevice): Promise<void>

    getAllStatuses(): Array<{ deviceId: string; status: RunStatusSnapshot }>

    subscribeToStatuses(
        listener: (deviceId: string, status: RunStatusSnapshot) => void
    ): () => void
}