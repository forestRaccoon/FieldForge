export type ProtocolErrorKind =
    | 'timeout' // устройство не ответило
    | 'frame' // ответ испорчен: CRC, длина, чужая функция
    | 'exception' // устройство ответило кодом ошибки
    | 'link' // нет физического соединения
    | 'closed' // связь отключена пользователем
    | 'aborted' // запрос отменён
    | 'unsupported' // запрос невозможен (нет адреса, только чтение и т. п.)

// Метки через Symbol.for: проверка работает, даже если модуль попал в бандл дважды.
const PROTOCOL_ERROR_MARK = Symbol.for('field-forge.protocol-error')
const DEVICE_EXCEPTION_MARK = Symbol.for('field-forge.device-exception')

function mark(target: object, symbol: symbol): void {
    Object.defineProperty(target, symbol, { value: true, enumerable: false, configurable: true })
}

function hasMark(e: unknown, symbol: symbol): boolean {
    return typeof e === 'object' && e !== null && (e as Record<symbol, unknown>)[symbol] === true
}

export class ProtocolError extends Error {
    readonly kind: ProtocolErrorKind
    readonly params: Record<string, string | number>

    constructor(kind: ProtocolErrorKind, message: string, params: Record<string, string | number> = {}) {
        super(message)
        this.name = 'ProtocolError'
        this.kind = kind
        this.params = params
        mark(this, PROTOCOL_ERROR_MARK)
    }

    /** Повторять ли запрос: таймаут и испорченный кадр — да, ответ устройства с ошибкой — нет. */
    get retryable(): boolean {
        return this.kind === 'timeout' || this.kind === 'frame'
    }
}

export class DeviceExceptionError extends ProtocolError {
    readonly exceptionCode: number
    readonly functionCode: number

    constructor(functionCode: number, exceptionCode: number, description: string) {
        super(
            'exception',
            `Устройство ответило ошибкой: ${description} (код 0x${hex2(exceptionCode)}, функция 0x${hex2(functionCode)})`,
            { exceptionCode, functionCode, description }
        )
        this.name = 'DeviceExceptionError'
        this.exceptionCode = exceptionCode
        this.functionCode = functionCode
        mark(this, DEVICE_EXCEPTION_MARK)
    }
}

function hex2(n: number): string {
    return n.toString(16).toUpperCase().padStart(2, '0')
}

export function isProtocolError(e: unknown, kind?: ProtocolErrorKind): e is ProtocolError {
    if (!(e instanceof ProtocolError) && !hasMark(e, PROTOCOL_ERROR_MARK)) return false
    if (kind !== undefined && (e as ProtocolError).kind !== kind) return false
    return true
}

export function isDeviceExceptionError(e: unknown): e is DeviceExceptionError {
    return e instanceof DeviceExceptionError || hasMark(e, DEVICE_EXCEPTION_MARK)
}

export function abortedError(): ProtocolError {
    return new ProtocolError('aborted', 'Запрос отменён')
}

export function closedError(): ProtocolError {
    return new ProtocolError('closed', 'Связь с оборудованием отключена')
}

export function timeoutError(timeoutMs: number): ProtocolError {
    return new ProtocolError('timeout', `Нет ответа за ${timeoutMs} мс`, { timeoutMs })
}

export function toError(e: unknown): Error {
    return e instanceof Error ? e : new Error(String(e))
}