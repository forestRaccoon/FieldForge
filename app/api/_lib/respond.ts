import { NextResponse } from 'next/server'
import { ZodError } from 'zod'

// =============================================================================
// УСПЕХ
// =============================================================================

export function ok<T>(data: T, status: number = 200): NextResponse {
    return NextResponse.json({ ok: true, data }, { status })
}

export function created<T>(data: T): NextResponse {
    return ok(data, 201)
}

// =============================================================================
// ОШИБКИ
// =============================================================================

export interface ApiErrorPayload {
    type: string
    message: string
    details?: unknown
}

export function fail(
    type: string,
    message: string,
    status: number = 400,
    details?: unknown
): NextResponse {
    const error: ApiErrorPayload = { type, message }
    if (details !== undefined) error.details = details

    return NextResponse.json({ ok: false, error }, { status })
}

/**
 * Стандартные ошибки.
 */
export const errors = {
    badRequest: (message = 'Неверные входные данные', details?: unknown) =>
        fail('bad-request', message, 400, details),

    notFound: (message = 'Ресурс не найден') =>
        fail('not-found', message, 404),

    conflict: (message = 'Конфликт', details?: unknown) =>
        fail('conflict', message, 409, details),

    internal: (message = 'Внутренняя ошибка сервера', details?: unknown) =>
        fail('internal-error', message, 500, details),
}

// =============================================================================
// ОБЁРТКА ДЛЯ HANDLER'ОВ
// =============================================================================

/**
 * Обёртка для Route Handler: ловит исключения, превращает ZodError в 400,
 * остальное — в 500. Убирает boilerplate try/catch из каждого эндпоинта.
 */
export function withErrorHandling(
    handler: () => Promise<NextResponse>
): Promise<NextResponse> {
    return handler().catch((e: unknown) => {
        if (e instanceof ZodError) {
            return fail(
                'schema',
                'Данные не прошли валидацию',
                400,
                e.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
            )
        }

        const message = e instanceof Error ? e.message : String(e)

        // Проверяем известные типы ошибок по подстроке
        if (message.includes('не найден') || message.includes('не найдено')) {
            return errors.notFound(message)
        }

        if (message.includes('не открыт')) {
            return fail('session-not-open', message, 409)
        }

        console.error('Необработанная ошибка в API:', e)
        return errors.internal(message)
    })
}