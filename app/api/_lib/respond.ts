import { NextResponse } from 'next/server'
import { ZodError } from 'zod'
import {
    AppError,
    ERROR_STATUS,
    formatZodIssues,
    isErrorCode,
    parseProfileKey,
    type ErrorPayload,
} from '@core/models'
import { toErrorPayload } from '@core/runtime'

// =============================================================================
// ОТВЕТЫ
// =============================================================================

export function ok<T>(data: T, status = 200): NextResponse {
    return NextResponse.json({ ok: true, data }, { status })
}

export function created<T>(data: T): NextResponse {
    return ok(data, 201)
}

export function failWith(payload: ErrorPayload): NextResponse {
    return NextResponse.json({ ok: false, error: payload }, { status: ERROR_STATUS[payload.code] ?? 500 })
}

/** ZodError тоже может прийти из другой копии модуля — проверяем и по форме. */
function asZodError(e: unknown): ZodError | null {
    if (e instanceof ZodError) return e
    if (typeof e === 'object' && e !== null) {
        const candidate = e as { name?: unknown; issues?: unknown }
        if (candidate.name === 'ZodError' && Array.isArray(candidate.issues)) return e as ZodError
    }
    return null
}

export function errorResponse(e: unknown): NextResponse {
    const zod = asZodError(e)
    if (zod) {
        return failWith({ code: 'schema', message: 'Данные не прошли проверку', details: formatZodIssues(zod) })
    }
    const payload = toErrorPayload(e)
    if (payload.code === 'internal') console.error('Необработанная ошибка в API:', e)
    return failWith(payload)
}

/** Любое исключение → ответ с кодом ошибки; тип ошибки определяется классом, а не текстом. */
export async function withErrorHandling<R extends Response>(handler: () => Promise<R>): Promise<R | NextResponse> {
    try {
        return await handler()
    } catch (e) {
        return errorResponse(e)
    }
}

// =============================================================================
// СОВМЕСТИМОСТЬ СО СТАРЫМИ РОУТАМИ КАТАЛОГА (вендоры, изображения)
// =============================================================================

export function fail(code: string, message: string, status?: number, details?: unknown): NextResponse {
    const c = isErrorCode(code) ? code : 'bad-request'
    const error: ErrorPayload = { code: c, message }
    if (details !== undefined) error.details = details
    return NextResponse.json({ ok: false, error }, { status: status ?? ERROR_STATUS[c] })
}

export const errors = {
    badRequest: (message = 'Неверные входные данные', details?: unknown) => fail('bad-request', message, 400, details),
    notFound: (message = 'Ресурс не найден') => fail('not-found', message, 404),
    conflict: (message = 'Конфликт', details?: unknown) => fail('conflict', message, 409, details),
    internal: (message = 'Внутренняя ошибка сервера', details?: unknown) => fail('internal', message, 500, details),
}

// =============================================================================
// ВХОДНЫЕ ДАННЫЕ
// =============================================================================

export const MAX_JSON_BYTES = 1024 * 1024

export async function readJson(request: Request, maxBytes = MAX_JSON_BYTES): Promise<unknown> {
    const declared = Number(request.headers.get('content-length') ?? '0')
    if (declared > maxBytes) {
        throw new AppError('bad-request', `Тело запроса больше ${Math.round(maxBytes / 1024)} КБ`)
    }
    const text = await request.text()
    if (text.length > maxBytes) {
        throw new AppError('bad-request', `Тело запроса больше ${Math.round(maxBytes / 1024)} КБ`)
    }
    if (!text.trim()) return {}
    try {
        return JSON.parse(text)
    } catch (e) {
        throw new AppError('bad-request', `Некорректный JSON: ${(e as Error).message}`)
    }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Next может отдать параметр как декодированным, так и нет — декодируем осторожно. */
function decodeParam(value: string): string {
    if (!value.includes('%')) return value
    try {
        return decodeURIComponent(value)
    } catch {
        return value
    }
}

export function uuidParam(value: string, name: string): string {
    const v = decodeParam(value)
    if (!UUID_RE.test(v)) throw new AppError('bad-request', `Некорректный ${name}`, { name })
    return v
}

export function profileKeyParam(value: string): string {
    const v = decodeParam(value)
    if (!parseProfileKey(v)) throw new AppError('bad-request', `Некорректный ключ профиля: ${v}`, { key: v })
    return v
}

// =============================================================================
// СКАЧИВАНИЕ
// =============================================================================

/** filename* в UTF-8 — русские имена не превращаются в подчёркивания. */
export function attachment(body: string | Buffer | ReadableStream<Uint8Array>, fileName: string, contentType: string): Response {
    const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
    const payload = Buffer.isBuffer(body) ? new Uint8Array(body) : body
    return new Response(payload, {
        headers: {
            'Content-Type': contentType,
            'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
            'Cache-Control': 'no-store',
        },
    })
}