#!/usr/bin/env node
// HTTP-сервер приложения: Next.js плюс вход по паролю для клиентов из локальной сети.
//   node scripts/server.mjs dev|start [-H адрес] [-p порт]   (обычно запускается из scripts/serve.mjs)
//
// Свой сервер, а не `next dev|start`: адрес клиента известен только сокету — Host и X-Forwarded-For
// присылает сам клиент. Клиенты с этого компьютера (loopback) пароль не вводят.
// Next получает заголовок X-FieldForge-Client: local | remote (присланный клиентом перезаписывается).
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { verifyPassword } from './auth.mjs'
import { dataDir } from './data-dir.mjs'

const [mode = 'dev', ...args] = process.argv.slice(2)
const arg = (names, fallback) => {
    const i = args.findIndex((a) => names.includes(a))
    return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const host = arg(['-H', '--hostname'], '127.0.0.1')
const port = Number(arg(['-p', '--port'], process.env.PORT ?? 3000))

process.env.NODE_ENV ??= mode === 'dev' ? 'development' : 'production'
const { default: next } = await import('next')

const SESSION_COOKIE = 'ff_session'
const SESSION_IDLE_MS = 12 * 60 * 60 * 1000
const MAX_FAILS = 5
const LOCK_MS = 60 * 1000

// --- пароль: data/settings.json → passwordHash (формат — core/system/settings.ts) ------------

const settingsFile = path.join(dataDir(mode), 'settings.json')
let cached = { mtime: -1, hash: null }

function passwordHash() {
    try {
        const { mtimeMs } = fs.statSync(settingsFile)
        if (mtimeMs !== cached.mtime) {
            const hash = JSON.parse(fs.readFileSync(settingsFile, 'utf-8')).passwordHash
            cached = { mtime: mtimeMs, hash: typeof hash === 'string' ? hash : null }
        }
    } catch {
        cached = { mtime: -1, hash: null }
    }
    return cached.hash
}

// --- сессии в памяти: перезапуск сервера и смена пароля завершают все -------------------------

const sessions = new Map() // токен → { hash, expires }
const fails = new Map() // адрес → { count, until }

function sessionOf(req) {
    const token = /(?:^|;\s*)ff_session=([A-Za-z0-9_-]+)/.exec(req.headers.cookie ?? '')?.[1]
    const session = token && sessions.get(token)
    if (!session) return false
    if (session.expires < Date.now() || session.hash !== passwordHash()) {
        sessions.delete(token)
        return false
    }
    session.expires = Date.now() + SESSION_IDLE_MS
    return true
}

function isLoopback(address = '') {
    return address === '::1' || address.startsWith('127.') || address.startsWith('::ffff:127.')
}

function sendJson(res, status, body, headers = {}) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers })
    res.end(JSON.stringify(body))
}

const fail = (res, status, code, message) => sendJson(res, status, { ok: false, error: { code, message } })

function readBody(req, limit) {
    return new Promise((resolve, reject) => {
        let size = 0
        const chunks = []
        req.on('data', (c) => {
            size += c.length
            if (size > limit) reject(new Error('too-large'))
            else chunks.push(c)
        })
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')))
        req.on('error', reject)
    })
}

async function login(req, res, address) {
    // Как у остальных изменяющих запросов: заголовок нельзя отправить с чужого сайта без preflight
    if (req.method !== 'POST' || req.headers['x-fieldforge'] !== '1') return fail(res, 403, 'forbidden', 'Нет заголовка X-FieldForge')

    const attempts = fails.get(address) ?? { count: 0, until: 0 }
    if (attempts.until > Date.now()) {
        return fail(res, 429, 'too-many-attempts', 'Слишком много попыток входа, подождите минуту')
    }
    const hash = passwordHash()
    if (!hash) return fail(res, 403, 'no-password', 'Пароль не задан: задайте его на компьютере, где запущен сервер')

    let password = ''
    try {
        password = String(JSON.parse(await readBody(req, 4096)).password ?? '')
    } catch {
        return fail(res, 400, 'bad-request', 'Некорректный запрос')
    }

    if (!(await verifyPassword(password, hash))) {
        attempts.count++
        if (attempts.count >= MAX_FAILS) Object.assign(attempts, { count: 0, until: Date.now() + LOCK_MS })
        fails.set(address, attempts)
        return fail(res, 401, 'wrong-password', 'Неверный пароль')
    }

    fails.delete(address)
    const token = crypto.randomBytes(32).toString('base64url')
    sessions.set(token, { hash, expires: Date.now() + SESSION_IDLE_MS })
    sendJson(res, 200, { ok: true, data: { loggedIn: true } }, {
        'Set-Cookie': `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/`,
    })
}

/** Без входа доступны страница входа, её картинки и статика сборки. */
const PUBLIC_FILES = new Set(['/login', '/icon.svg', '/favicon.ico', '/logo.svg', '/login-bg.svg'])

function isPublic(pathname) {
    return PUBLIC_FILES.has(pathname) || pathname.startsWith('/_next/')
}

// --- запуск ---------------------------------------------------------------------------------

const app = next({ dev: mode === 'dev', hostname: host, port })
const handle = app.getRequestHandler()
await app.prepare()

http.createServer((req, res) => {
    const address = req.socket.remoteAddress ?? ''
    const local = isLoopback(address)
    req.headers['x-fieldforge-client'] = local ? 'local' : 'remote'

    if (!local) {
        const { pathname } = new URL(req.url ?? '/', 'http://x')
        if (pathname === '/api/auth/login') {
            login(req, res, address).catch(() => fail(res, 500, 'internal', 'Ошибка входа'))
            return
        }
        if (!isPublic(pathname) && !sessionOf(req)) {
            if (pathname.startsWith('/api/')) return fail(res, 401, 'unauthorized', 'Требуется вход по паролю')
            res.writeHead(302, { Location: '/login', 'Cache-Control': 'no-store' })
            return res.end()
        }
    }
    handle(req, res)
}).listen(port, host, () => {
    console.log(`[FieldForge] http://${host === '0.0.0.0' ? 'localhost' : host}:${port} (${mode})`)
})
