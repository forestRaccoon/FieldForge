import type {
    DeviceAddress,
    EnvironmentKind,
    ParameterValue,
    Profile,
    ProfileParameter,
    ProjectDevice,
    ProjectEnvironment,
    ProtocolFamily,
} from '@core/models'
import type { LinkStatsSnapshot } from './diagnostics'
import type { Priority } from './queue'

export interface RequestOptions {
    priority: Priority
    signal?: AbortSignal
    timeout?: number
    retries?: number
    /** writeMany: вызывается после каждого параметра пачки (прогресс записи). */
    onWritten?: () => void
}

/** Устройство для обмена. Протокольные настройки (порядок байт и т. п.) драйвер выводит сам. */
export interface DeviceTarget {
    address: DeviceAddress
    profile: Profile
    overrides?: ProjectDevice['overrides']
}

export type ReadOutcome = { ok: true; value: ParameterValue } | { ok: false; error: Error }
export type WriteOutcome = { ok: true } | { ok: false; error: Error }

export interface WriteItem {
    parameter: ProfileParameter
    value: ParameterValue
}

// =============================================================================
// ИДЕНТИФИКАЦИЯ И СКАНИРОВАНИЕ
// =============================================================================

/** Что устройство сообщило о себе (0x2B / 0x1018 / Device). */
export interface DeviceIdentity {
    family: ProtocolFamily
    vendorName?: string
    vendorId?: number
    productName?: string
    productCode?: string
    revision?: string
    modelName?: string
    serialNumber?: string
    raw: Record<string, string | number>
}

export interface IdentificationResult {
    method: 'identity' | 'fingerprint' | null
    identity: DeviceIdentity | null
    /** Ключи подходящих профилей, лучший первым. */
    candidates: string[]
    /** Сколько записей отпечатка совпало у каждого кандидата (если опознание шло по отпечатку). */
    scores?: Record<string, { matched: number; total: number }>
}

export interface ScanProgress {
    total: number
    scanned: number
    found: number
    current: string
}

export interface ScanFound {
    address: DeviceAddress
    identification: IdentificationResult
}

export interface ScanCallbacks {
    onProgress?: (progress: ScanProgress) => void
    onFound?: (found: ScanFound) => void
}

// =============================================================================
// СОСТОЯНИЕ И СОБЫТИЯ
// =============================================================================

export type DriverConnectionState = 'stopped' | 'connecting' | 'connected' | 'error'

export interface EndpointStatus {
    endpoint: string
    state: DriverConnectionState
    error: string | null
}

export interface DriverStatus {
    state: DriverConnectionState
    error: string | null
    description: string
    endpoints: EndpointStatus[]
}

/**
 * Сообщения от устройств без запроса:
 * CANopen — heartbeat (alive/lost), EMCY (emergency); BACnet — I-Am, COV.
 */
export type DeviceEvent =
    | { type: 'alive'; address: DeviceAddress }
    | { type: 'lost'; address: DeviceAddress; reason: string }
    | { type: 'emergency'; address: DeviceAddress; code: number; message: string }

// =============================================================================
// ДРАЙВЕР
// =============================================================================

/** Драйвер протокола для одного окружения. Все обмены идут через его очередь. */
export interface ProtocolDriver {
    readonly kind: EnvironmentKind
    readonly family: ProtocolFamily

    start(): Promise<void>
    stop(): Promise<void>
    dispose(): Promise<void>
    getStatus(): DriverStatus
    onStatusChange(listener: (status: DriverStatus) => void): () => void

    /** Таймауты и периоды без пересоздания канала. При смене link драйвер пересоздаётся. */
    applySettings(env: ProjectEnvironment): void
    /** Закрыть ресурсы устройств, которых больше нет в проекте. */
    retainDevices(addresses: DeviceAddress[]): Promise<void>

    /** Результат по каждому параметру; не бросает из-за отдельных параметров. */
    readMany(target: DeviceTarget, parameters: ProfileParameter[], options: RequestOptions): Promise<Map<string, ReadOutcome>>
    /** Пишет в переданном порядке (порядок задаёт runtime: роли подключения — последними). */
    writeMany(target: DeviceTarget, items: WriteItem[], options: RequestOptions): Promise<Map<string, WriteOutcome>>

    identify(address: DeviceAddress, catalog: Profile[], options: RequestOptions): Promise<IdentificationResult>

    /** Проверяет параметры сканирования по схеме протокола; бросает ZodError или AppError. */
    parseScanRequest(input: unknown): unknown
    scan(request: unknown, catalog: Profile[], signal: AbortSignal, callbacks?: ScanCallbacks): Promise<ScanFound[]>

    onDeviceEvent?(listener: (event: DeviceEvent) => void): () => void

    /** Счётчики обмена с устройством (диагностика линии); null — обменов с ним ещё не было. */
    getDiagnostics(address: DeviceAddress): LinkStatsSnapshot | null
    resetDiagnostics(): void
    /** Растёт с каждой попыткой обмена: есть ли что обновить в окне. */
    readonly diagnosticsVersion: number
}