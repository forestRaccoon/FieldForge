import type {
    Project,
    Profile,
    ProjectDevice,
    Address,
} from '@core/models'
import type { DeviceSession, RunStatusPoller, RunStatusSnapshot } from '@core/device'
import type { ITransport } from '@core/transport'
import type { IdentificationResult } from '@core/scanner'

// =============================================================================
// ТИПЫ
// =============================================================================

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface DeviceRuntimeState {
    deviceId: string
    session: DeviceSession
    poller: RunStatusPoller | null
    lastStatus: RunStatusSnapshot | null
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

    ensureDeviceSessionFromFrontend(device: ProjectDevice): Promise<void>

    /**
     * Разово опрашивает устройство для идентификации (0x2B + fingerprint).
     * Не создаёт долгоживущую сессию, работает через временный ModbusClient.
     * Используется для кнопки «Опознать» у Unknown-устройств.
     */
    identifyDeviceOnce(device: ProjectDevice): Promise<IdentificationResult>

    getAllStatuses(): Array<{ deviceId: string; status: RunStatusSnapshot }>

    subscribeToStatuses(
        listener: (deviceId: string, status: RunStatusSnapshot) => void
    ): () => void
}