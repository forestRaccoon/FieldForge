import type {
    ByteOrder,
    DeviceAddress,
    ParameterValue,
    ProfileParameter,
    ProtocolFamily,
} from '@core/models'
import type { Priority } from './queue'

export interface RequestOptions {
    priority: Priority
    signal?: AbortSignal
    /** Переопределение таймаута окружения (сканирование). */
    timeout?: number
    /** Переопределение числа повторов окружения. */
    retries?: number
}

/** Всё, что драйверу нужно знать об устройстве для обмена. */
export interface DeviceTarget {
    address: DeviceAddress
    /** Modbus: порядок байт для значений из нескольких регистров. */
    byteOrder: ByteOrder
    /** Modbus: регистров за запрос с учётом профиля. */
    maxReadRegisters: number
}

export type ReadOutcome = { ok: true; value: ParameterValue } | { ok: false; error: Error }
export type WriteOutcome = { ok: true } | { ok: false; error: Error }

export interface WriteItem {
    parameter: ProfileParameter
    value: ParameterValue
}

/** Что устройство сообщило о себе (0x2B / объект 0x1018 / Device). */
export interface DeviceIdentity {
    family: ProtocolFamily
    vendorName?: string
    productName?: string
    productCode?: string
    revision?: string
    modelName?: string
    raw: Record<string, string | number>
}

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
    /** TCP: состояние соединений с отдельными хостами. */
    endpoints: EndpointStatus[]
}

/** Драйвер протокола для одного окружения. */
export interface ProtocolDriver {
    readonly family: ProtocolFamily

    start(): Promise<void>
    stop(): Promise<void>
    getStatus(): DriverStatus
    onStatusChange(listener: (status: DriverStatus) => void): () => void

    /** Результат по каждому параметру; не бросает исключений из-за отдельных параметров. */
    readMany(target: DeviceTarget, parameters: ProfileParameter[], options: RequestOptions): Promise<Map<string, ReadOutcome>>
    /** Порядок записи определяет драйвер: параметры с connectionRole — последними. */
    writeMany(target: DeviceTarget, items: WriteItem[], options: RequestOptions): Promise<Map<string, WriteOutcome>>

    /** Отвечает ли кто-нибудь по адресу. */
    probe(address: DeviceAddress, options: RequestOptions): Promise<boolean>
    /** null — устройство не поддерживает идентификацию. */
    readIdentity(address: DeviceAddress, options: RequestOptions): Promise<DeviceIdentity | null>
}