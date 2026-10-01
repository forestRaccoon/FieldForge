import { NextResponse, type NextRequest } from 'next/server'

// =============================================================================
// ЗАЩИТА API
// =============================================================================
//
// 1. Host — только localhost (защита от DNS rebinding) + FIELDFORGE_ALLOWED_HOSTS.
// 2. Origin, если есть, — только свой (запросы с чужих сайтов).
// 3. Изменяющие запросы — только с заголовком X-FieldForge: его нельзя отправить
//    с чужого сайта без preflight, а на preflight сервер не отвечает разрешением.

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']
const EXTRA_HOSTS = (process.env.FIELDFORGE_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
const ALLOWED_HOSTS = new Set([...LOCAL_HOSTS, ...EXTRA_HOSTS])

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

function hostnameOf(host: string): string {
    const h = host.toLowerCase()
    if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1)
    return h.split(':')[0]
}

function deny(message: string): NextResponse {
    return NextResponse.json({ ok: false, error: { code: 'forbidden', message } }, { status: 403 })
}

export function middleware(request: NextRequest): NextResponse {
    const host = request.headers.get('host')
    if (!host || !ALLOWED_HOSTS.has(hostnameOf(host))) return deny('Недопустимый адрес сервера')

    const origin = request.headers.get('origin')
    if (origin) {
        let originHost: string
        try {
            originHost = new URL(origin).host.toLowerCase()
        } catch {
            return deny('Некорректный Origin')
        }
        if (originHost !== host.toLowerCase()) return deny('Запрос с другого сайта')
    }

    if (!SAFE_METHODS.has(request.method)) {
        if (request.headers.get('x-fieldforge') !== '1') return deny('Нет заголовка X-FieldForge')
        const type = request.headers.get('content-type') ?? ''
        if (type && !type.startsWith('application/json') && !type.startsWith('multipart/form-data')) {
            return deny('Недопустимый Content-Type')
        }
    }

    return NextResponse.next()
}

export const config = { matcher: '/api/:path*' }