// =============================================================================
// ЗАЩИТА API
// =============================================================================
//
// 1. Host — localhost и FIELDFORGE_ALLOWED_HOSTS; IPv4 частных сетей — только если в настройках
//    включён доступ из локальной сети (FIELDFORGE_NETWORK=1 выставляет scripts/serve.mjs). Доменные имена не пропускаются: защита от DNS rebinding —
//    при подмене DNS в Host приходит имя чужого домена, а не IP-адрес.
// 2. Origin, если есть, — только свой (запросы с чужих сайтов).
// 3. Изменяющие запросы — только с заголовком X-FieldForge: его нельзя отправить
//    с чужого сайта без preflight, а на preflight сервер не отвечает разрешением.
//
// Вызывается из middleware и напрямую из роутов импорта архивов: middleware буферизует тело запроса,
// а архив с руководствами весит гигабайты.

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']
const EXTRA_HOSTS = (process.env.FIELDFORGE_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
const ALLOWED_HOSTS = new Set([...LOCAL_HOSTS, ...EXTRA_HOSTS])

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

// application/pdf — руководства к моделям, application/zip — архивы: тело запроса и есть файл
const BODY_TYPES = ['application/json', 'multipart/form-data', 'application/pdf', 'application/zip', 'application/x-zip-compressed']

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
    return ALLOWED_HOSTS.has(hostname) || (process.env.FIELDFORGE_NETWORK === '1' && isPrivateIpv4(hostname))
}

function hostnameOf(host: string): string {
    const h = host.toLowerCase()
    if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1)
    return h.split(':')[0]
}

/** Причина отказа или null, если запрос допустим. */
export function rejectReason(request: Request): string | null {
    const host = request.headers.get('host')
    if (!host || !isAllowedHost(host)) return 'Недопустимый адрес сервера'

    const origin = request.headers.get('origin')
    if (origin) {
        let originHost: string
        try {
            originHost = new URL(origin).host.toLowerCase()
        } catch {
            return 'Некорректный Origin'
        }
        if (originHost !== host.toLowerCase()) return 'Запрос с другого сайта'
    }

    if (!SAFE_METHODS.has(request.method)) {
        if (request.headers.get('x-fieldforge') !== '1') return 'Нет заголовка X-FieldForge'
        const type = request.headers.get('content-type') ?? ''
        if (type && !BODY_TYPES.some((t) => type.startsWith(t))) return 'Недопустимый Content-Type'
    }
    return null
}

/**
 * Запрос с этого компьютера: заголовок выставляет scripts/server.mjs по адресу сокета (присланный клиентом
 * перезаписывается). Без него (запуск `next` напрямую) запрос считается удалённым.
 */
export function isLocalClient(request: Request): boolean {
    return request.headers.get('x-fieldforge-client') === 'local'
}
