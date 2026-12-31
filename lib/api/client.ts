import type { ErrorCode, ErrorParams, ErrorPayload } from '@core/models'

// =============================================================================
// ОШИБКИ
// =============================================================================

export type ClientErrorCode = ErrorCode | 'network' | 'invalid-response'

export class ApiClientError extends Error {
    readonly code: ClientErrorCode
    readonly status: number
    readonly params: ErrorParams
    readonly details: unknown

    constructor(code: ClientErrorCode, message: string, status: number, params: ErrorParams = {}, details?: unknown) {
        super(message)
        this.name = 'ApiClientError'
        this.code = code
        this.status = status
        this.params = params
        this.details = details
    }
}

/** Ошибка в одном виде для UI: из ApiClientError, ErrorPayload (результат по параметру) или Error. */
export interface ClientErrorInfo {
    code: ClientErrorCode
    message: string
    params: ErrorParams
    details?: unknown
}

function isErrorPayload(e: unknown): e is ErrorPayload {
    return (
        typeof e === 'object' &&
        e !== null &&
        typeof (e as ErrorPayload).code === 'string' &&
        typeof (e as ErrorPayload).message === 'string'
    )
}

export function toClientError(e: unknown): ClientErrorInfo {
    if (e instanceof ApiClientError) return { code: e.code, message: e.message, params: e.params, details: e.details }
    if (isErrorPayload(e)) return { code: e.code, message: e.message, params: e.params ?? {}, details: e.details }
    return { code: 'internal', message: e instanceof Error ? e.message : String(e), params: {} }
}

export function isAbortError(e: unknown): boolean {
    return e instanceof DOMException && e.name === 'AbortError'
}

// =============================================================================
// ЗАГОЛОВКИ
// =============================================================================

const CSRF_HEADER = 'X-FieldForge'
const PROJECT_HEADER = 'X-Project-Id'

let currentProjectId: string | null = null

/** Страница проекта задаёт свой projectId: команды не применятся к другому открытому проекту. */
export function setApiProjectId(projectId: string | null): void {
    currentProjectId = projectId
}

// =============================================================================
// ЗАПРОСЫ
// =============================================================================

interface RequestOptions {
    signal?: AbortSignal
    /** Команда другому открытому проекту (рельс: сохранить или закрыть проект в фоне). */
    projectId?: string
}

async function send(method: string, url: string, body: unknown, options: RequestOptions = {}): Promise<Response> {
    const headers: Record<string, string> = { [CSRF_HEADER]: '1' }
    const projectId = options.projectId ?? currentProjectId
    if (projectId) headers[PROJECT_HEADER] = projectId

    let payload: BodyInit | undefined
    if (body instanceof FormData) {
        payload = body
    } else if (body !== undefined) {
        payload = JSON.stringify(body)
        headers['Content-Type'] = 'application/json'
    }

    try {
        return await fetch(url, { method, headers, body: payload, signal: options.signal, cache: 'no-store' })
    } catch (e) {
        if (isAbortError(e)) throw e
        throw new ApiClientError('network', 'Сервер недоступен', 0)
    }
}

async function parse<T>(response: Response): Promise<T> {
    let body: { ok?: boolean; data?: T; error?: ErrorPayload } | null = null
    try {
        body = await response.json()
    } catch {
        // ниже
    }
    // Вход из сети истёк или пароль сменили (ответ scripts/server.mjs) — на страницу входа
    if (response.status === 401 && String(body?.error?.code) === 'unauthorized' && window.location.pathname !== '/login') {
        window.location.assign('/login')
    }
    if (body?.ok === true) return body.data as T
    if (body?.ok === false && body.error) {
        const e = body.error
        throw new ApiClientError(e.code, e.message, response.status, e.params ?? {}, e.details)
    }
    throw new ApiClientError('invalid-response', `Некорректный ответ сервера (${response.status})`, response.status)
}

async function request<T>(method: string, url: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return parse<T>(await send(method, url, body, options))
}

export const api = {
    get: <T>(url: string, options?: RequestOptions) => request<T>('GET', url, undefined, options),
    post: <T>(url: string, body?: unknown, options?: RequestOptions) => request<T>('POST', url, body ?? {}, options),
    put: <T>(url: string, body?: unknown, options?: RequestOptions) => request<T>('PUT', url, body ?? {}, options),
    patch: <T>(url: string, body?: unknown, options?: RequestOptions) => request<T>('PATCH', url, body ?? {}, options),
    delete: <T>(url: string, options?: RequestOptions) => request<T>('DELETE', url, undefined, options),
    upload: <T>(url: string, form: FormData, options?: RequestOptions) => request<T>('POST', url, form, options),
}

/**
 * POST, ответом на который приходит поток событий (сканирование).
 * Ошибка до начала потока приходит обычным JSON и бросается как ApiClientError.
 */
export async function postStream<E>(
    url: string,
    body: unknown,
    onEvent: (event: E) => void,
    signal?: AbortSignal
): Promise<void> {
    const response = await send('POST', url, body, { signal })
    if (!(response.headers.get('content-type') ?? '').startsWith('text/event-stream')) {
        await parse<unknown>(response)
        throw new ApiClientError('invalid-response', 'Сервер не вернул поток событий', response.status)
    }

    const reader = response.body?.getReader()
    if (!reader) throw new ApiClientError('invalid-response', 'Поток недоступен', response.status)

    const decoder = new TextDecoder()
    let buffer = ''
    for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const blocks = buffer.split(/\r?\n\r?\n/)
        buffer = blocks.pop() ?? ''
        for (const block of blocks) {
            const data = block
                .split(/\r?\n/)
                .filter((line) => line.startsWith('data:'))
                .map((line) => line.slice(5).trimStart())
                .join('\n')
            if (!data) continue
            try {
                onEvent(JSON.parse(data) as E)
            } catch {
                // повреждённое событие пропускаем
            }
        }
    }
}

/**
 * Отправка файла телом запроса (без multipart) с прогрессом: fetch не сообщает о ходе отправки,
 * а руководства весят сотни мегабайт.
 */
export function sendFile<T>(
    method: 'POST' | 'PUT',
    url: string,
    file: Blob,
    onProgress?: (fraction: number) => void,
    signal?: AbortSignal
): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open(method, url)
        xhr.setRequestHeader(CSRF_HEADER, '1')
        if (currentProjectId) xhr.setRequestHeader(PROJECT_HEADER, currentProjectId)
        xhr.setRequestHeader('Content-Type', file.type || 'application/pdf')
        xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total)
        xhr.onerror = () => reject(new ApiClientError('network', 'Сервер недоступен', 0))
        xhr.onabort = () => reject(new DOMException('Отменено', 'AbortError'))
        xhr.onload = () => {
            parse<T>(new Response(xhr.responseText, { status: xhr.status })).then(resolve, reject)
        }
        signal?.addEventListener('abort', () => xhr.abort(), { once: true })
        xhr.send(file)
    })
}

export function encodeSegment(value: string): string {
    return encodeURIComponent(value)
}