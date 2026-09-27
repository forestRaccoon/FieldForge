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

/**
 * Ошибка API, которую можно поймать в UI.
 */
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
            // Для multipart не ставим Content-Type — браузер сам добавит boundary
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
// УТИЛИТЫ ДЛЯ URL
// =============================================================================

/** Encode ключа профиля для URL. `veda-mc.vf-101@1.0.0` → `veda-mc.vf-101%401.0.0` */
export function encodeProfileKey(key: string): string {
    return encodeURIComponent(key)
}

/** Encode имени файла проекта для URL. */
export function encodeFileName(name: string): string {
    return encodeURIComponent(name)
}

// =============================================================================
// ЛОКАЛИЗАЦИЯ ОШИБОК
// =============================================================================

/**
 * Карта известных типов ошибок бэкенда на ключи локализации.
 *
 * Бэкенд возвращает `type` (машинный код) и `message` (человекочитаемый текст
 * на русском). UI использует эту карту, чтобы подставить перевод по ключу
 * вместо русского сообщения.
 *
 * Если тип не найден — показывается исходный message от бэкенда.
 */
const ERROR_TYPE_TO_KEY: Record<string, TranslationKey> = {
    // Из withErrorHandling и respond
    'bad-request': 'error.invalidResponse',
    'not-found': 'error.profileNotFound',
    'conflict': 'error.missingProfiles',
    'internal-error': 'error.unknown',
    'invalid-response': 'error.invalidResponse',
    'schema': 'error.invalidResponse',

    // Из importProfile
    'invalid-json': 'error.invalidResponse',
    'code-conflict': 'error.missingProfiles',
    'needs-overwrite-confirmation': 'import.exists',
    'save-failed': 'error.writeError',

    // Из сессий
    'session-not-open': 'error.sessionNotOpen',
    'device-not-found': 'error.profileNotFound',
    'scan-not-found': 'error.profileNotFound',

    // Общие
    'read-error': 'error.readError',
    'write-error': 'error.writeError',
    'timeout': 'error.timeout',
    'connection-error': 'error.connection',
}

/**
 * Возвращает ключ локализации для ошибки API или null.
 * Используется в UI для перевода сообщений об ошибках.
 */
export function getErrorTranslationKey(
    error: ApiClientError
): TranslationKey | null {
    return ERROR_TYPE_TO_KEY[error.type] ?? null
}