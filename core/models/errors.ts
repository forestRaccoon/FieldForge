// =============================================================================
// КОДЫ ОШИБОК ПРИЛОЖЕНИЯ
// =============================================================================

export const ERROR_STATUS = {
    // запрос
    'bad-request': 400,
    schema: 400,
    'unsupported-format': 400,
    forbidden: 403,

    // ресурсы
    'not-found': 404,
    'project-not-found': 404,
    'profile-not-found': 404,
    'device-not-found': 404,

    // конфликты состояния
    conflict: 409,
    'project-exists': 409,
    'profile-exists': 409,
    'profile-conflict': 409,
    'no-project-open': 409,
    'project-mismatch': 409,
    'not-connected': 409,
    'device-not-identified': 409,
    'device-detached': 409,
    'scan-in-progress': 409,
    'write-requires-stop': 409,
    'request-aborted': 409,

    // значения
    'value-invalid': 422,
    'write-forbidden': 422,

    // оборудование
    'link-failed': 502,
    'device-exception': 502,
    'device-bad-response': 502,
    'device-timeout': 504,
    'protocol-unsupported': 422,

    internal: 500,
} as const satisfies Record<string, number>

export type ErrorCode = keyof typeof ERROR_STATUS
export type ErrorParams = Record<string, string | number | boolean | null>

export interface ErrorPayload {
    code: ErrorCode
    /** Запасной текст для журнала; пользователю показывается перевод по code. */
    message: string
    params?: ErrorParams
    details?: unknown
}

export function isErrorCode(value: unknown): value is ErrorCode {
    return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ERROR_STATUS, value)
}

// =============================================================================
// МЕТКИ КЛАССОВ
// =============================================================================
//
// Next.js собирает каждый роут в отдельный серверный бандл, а синглтоны живут
// в globalThis и пересекают границы бандлов. Классы в разных бандлах — разные
// конструкторы, поэтому instanceof не срабатывает. Symbol.for даёт один и тот
// же символ везде, поэтому проверка по метке работает всегда.

const APP_ERROR_MARK = Symbol.for('field-forge.app-error')

function mark(target: object, symbol: symbol): void {
    Object.defineProperty(target, symbol, { value: true, enumerable: false, configurable: true })
}

function hasMark(e: unknown, symbol: symbol): boolean {
    return typeof e === 'object' && e !== null && (e as Record<symbol, unknown>)[symbol] === true
}

// =============================================================================
// ОШИБКА ПРИЛОЖЕНИЯ
// =============================================================================

export class AppError extends Error {
    readonly code: ErrorCode
    readonly status: number
    readonly params: ErrorParams
    readonly details: unknown

    constructor(code: ErrorCode, message: string, params: ErrorParams = {}, details?: unknown) {
        super(message)
        this.name = 'AppError'
        this.code = code
        this.status = ERROR_STATUS[code]
        this.params = params
        this.details = details
        mark(this, APP_ERROR_MARK)
    }

    toPayload(): ErrorPayload {
        const payload: ErrorPayload = { code: this.code, message: this.message }
        if (Object.keys(this.params).length > 0) payload.params = this.params
        if (this.details !== undefined) payload.details = this.details
        return payload
    }
}

export function isAppError(e: unknown): e is AppError {
    return e instanceof AppError || hasMark(e, APP_ERROR_MARK)
}