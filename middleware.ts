import { NextResponse, type NextRequest } from 'next/server'

// =============================================================================
// ЗАЩИТА API
// =============================================================================
//
// 1. Host — localhost, IPv4 частных сетей (открытие с другой машины в локальной сети)
//    и FIELDFORGE_ALLOWED_HOSTS. Доменные имена не пропускаются: защита от DNS rebinding —
//    при подмене DNS в Host приходит имя чужого домена, а не IP-адрес.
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

/** 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16 — адрес, по которому сервер открыт в локальной сети. */
function isPrivateIpv4(hostname: string): boolean {
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname)
    if (!m) return false
    const [a, b, c, d] = m.slice(1).map(Number)
    if ([a, b, c, d].some((n) => n > 255)) return false
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

function isAllowedHost(host: string): boolean {
    const hostname = hostnameOf(host)
    return ALLOWED_HOSTS.has(hostname) || isPrivateIpv4(hostname)
}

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
    if (!host || !isAllowedHost(host)) return deny('Недопустимый адрес сервера')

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