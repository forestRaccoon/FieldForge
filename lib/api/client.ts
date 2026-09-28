import type { TranslationKey } from '@/messages'

// =============================================================================
// ТИПЫ
// =============================================================================

export interface ApiSuccess<T> {
    ok: true
    data: T
}

export interface ApiError {
    ok: false
    error: {
        type: string
        message: string
        details?: unknown
    }
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError

export class ApiClientError extends Error {
    readonly type: string
    readonly details: unknown

    constructor(type: string, message: string, details?: unknown) {
        super(message)
        this.name = 'ApiClientError'
        this.type = type
        this.details = details
    }
}

// =============================================================================
// БАЗОВЫЙ ЗАПРОС
// =============================================================================

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
    const isMultipart = options.body instanceof FormData

    const response = await fetch(url, {
        ...options,
        headers: {
            ...(isMultipart ? {} : { 'Content-Type': 'application/json' }),
            ...options.headers,
        },
    })

    let body: ApiResponse<T>
    try {
        body = await response.json()
    } catch {
        throw new ApiClientError(
            'invalid-response',
            `Сервер вернул некорректный ответ (${response.status})`
        )
    }

    if (!body.ok) {
        throw new ApiClientError(body.error.type, body.error.message, body.error.details)
    }

    return body.data
}

// =============================================================================
// ХЕЛПЕРЫ
// =============================================================================

export const api = {
    get<T>(url: string): Promise<T> {
        return request<T>(url, { method: 'GET' })
    },

    post<T>(url: string, body?: unknown, opts?: { multipart?: boolean }): Promise<T> {
        if (opts?.multipart && body instanceof FormData) {
            return request<T>(url, { method: 'POST', body })
        }
        return request<T>(url, {
            method: 'POST',
            body: body !== undefined ? JSON.stringify(body) : undefined,
        })
    },

    put<T>(url: string, body?: unknown): Promise<T> {
        return request<T>(url, {
            method: 'PUT',
            body: body !== undefined ? JSON.stringify(body) : undefined,
        })
    },

    delete<T>(url: string): Promise<T> {
        return request<T>(url, { method: 'DELETE' })
    },
}

// =============================================================================
// URL
// =============================================================================

export function encodeProfileKey(key: string): string {
    return encodeURIComponent(key)
}

export function encodeFileName(name: string): string {
    return encodeURIComponent(name)
}

// =============================================================================
// ЛОКАЛИЗАЦИЯ ОШИБОК
// =============================================================================

const ERROR_TYPE_TO_KEY: Record<string, TranslationKey> = {
    // Общие
    'bad-request': 'error.invalidResponse',
    'not-found': 'error.profileNotFound',
    'conflict': 'error.missingProfiles',
    'internal-error': 'error.unknown',
    'invalid-response': 'error.invalidResponse',
    'schema': 'error.invalidResponse',

    // Импорт профилей
    'invalid-json': 'error.invalidResponse',
    'code-conflict': 'error.missingProfiles',
    'needs-overwrite-confirmation': 'import.exists',
    'save-failed': 'error.writeError',

    // Сессии
    'session-not-open': 'error.sessionNotOpen',
    'device-session-error': 'error.deviceSession',
    'device-not-found': 'error.profileNotFound',
    'device-not-identified': 'error.deviceNotIdentified',
    'scan-not-found': 'error.profileNotFound',

    // Чтение / запись
    'read-error': 'error.readError',
    'write-error': 'error.writeError',
    'timeout': 'error.timeout',
    'connection-error': 'error.connection',
}

export function getErrorTranslationKey(
    error: ApiClientError
): TranslationKey | null {
    return ERROR_TYPE_TO_KEY[error.type] ?? null
}