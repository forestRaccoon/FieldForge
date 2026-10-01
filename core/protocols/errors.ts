export type ProtocolErrorKind =
    | 'timeout' // устройство не ответило
    | 'frame' // ответ испорчен: CRC, длина, чужая функция
    | 'exception' // устройство ответило кодом ошибки
    | 'link' // нет физического соединения
    | 'closed' // связь отключена пользователем
    | 'aborted' // запрос отменён
    | 'unsupported' // запрос невозможен (нет адреса, только чтение и т. п.)

export class ProtocolError extends Error {
    readonly kind: ProtocolErrorKind
    readonly params: Record<string, string | number>

    constructor(kind: ProtocolErrorKind, message: string, params: Record<string, string | number> = {}) {
        super(message)
        this.name = 'ProtocolError'
        this.kind = kind
        this.params = params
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
    }
}

function hex2(n: number): string {
    return n.toString(16).toUpperCase().padStart(2, '0')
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

export function isProtocolError(e: unknown, kind?: ProtocolErrorKind): e is ProtocolError {
    return e instanceof ProtocolError && (kind === undefined || e.kind === kind)
}

export function toError(e: unknown): Error {
    return e instanceof Error ? e : new Error(String(e))
}