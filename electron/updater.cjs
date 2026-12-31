// Обновление portable-сборки (zip) из релизов GitHub: проверка при запуске и раз в 4 часа, загрузка в фоне,
// установка после выхода из программы. electron-updater на Windows обновляет только установщик NSIS — поэтому своё.
// Новая версия распаковывается рядом с папкой программы (тот же диск), после выхода PowerShell меняет папки
// двумя переименованиями и при неудаче возвращает старую. Данные (%APPDATA%\field-forge) не трогаются.
const { spawn } = require('node:child_process')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Readable, Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')

// Вне Electron (самопроверка под Node) модуль 'electron' — путь к бинарнику, а не API
const { app, net } = process.versions.electron ? require('electron') : {}

const REPO = 'forestRaccoon/FieldForge'
const FIRST_CHECK_MS = 30_000
const CHECK_EVERY_MS = 4 * 60 * 60_000
const ASSET = /^FieldForge-.+-win-x64\.zip$/

/** 'v0.0.12' → [0, 0, 12]; не x.y.z — null (такие теги не рассматриваются). */
function parseVersion(text) {
    const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(text ?? '').trim())
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** Версия a новее b. */
function isNewer(a, b) {
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
    return false
}

/** Самый новый релиз с zip для Windows новее current, иначе null. Черновики пропускаются, пре-релизы — нет: пока все выпуски такие. */
function pickUpdate(releases, current) {
    let best = null
    let bestVersion = parseVersion(current)
    for (const r of Array.isArray(releases) ? releases : []) {
        const v = parseVersion(r?.tag_name)
        const asset = Array.isArray(r?.assets) ? r.assets.find((a) => ASSET.test(a?.name ?? '')) : null
        if (r.draft || !v || !asset || !bestVersion || !isNewer(v, bestVersion)) continue
        if (!String(asset.browser_download_url).startsWith('https://') || !(asset.size > 0)) continue
        bestVersion = v
        best = { version: v.join('.'), url: asset.browser_download_url, size: asset.size, digest: asset.digest ?? null }
    }
    return best
}

/** Скачивает файл, сверяя размер и sha256 (digest GitHub — «sha256:…»). onProgress — доля 0…1. */
async function downloadVerified(fetchImpl, { url, size, digest }, file, onProgress) {
    const res = await fetchImpl(url)
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    const hash = crypto.createHash('sha256')
    let received = 0
    const meter = new Transform({
        transform(chunk, _encoding, done) {
            hash.update(chunk)
            received += chunk.length
            onProgress(Math.min(1, received / size))
            done(null, chunk)
        },
    })
    await pipeline(Readable.fromWeb(res.body), meter, fs.createWriteStream(file))
    if (received !== size) throw new Error(`получено ${received} байт из ${size}`)
    if (digest && digest !== `sha256:${hash.digest('hex')}`) throw new Error('контрольная сумма архива не совпала')
}

// Скрипты PowerShell — только ASCII; пути приходят в переменных окружения (кириллица в путях не портится)
const EXTRACT_PS = `
$ErrorActionPreference = 'Stop'
try {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::ExtractToDirectory($env:FF_ZIP, $env:FF_DEST)
} catch {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
`

const SWAP_PS = `
$ErrorActionPreference = 'Stop'
function Log($text) { Add-Content -LiteralPath $env:FF_LOG -Encoding UTF8 -Value $text }
function Move-Dir($from, $to) {
    for ($i = 0; $i -lt 60; $i++) {
        try { Rename-Item -LiteralPath $from -NewName (Split-Path -Leaf $to); return $true } catch { $reason = $_.Exception.Message; Start-Sleep -Milliseconds 500 }
    }
    Log ('cannot rename ' + $from + ': ' + $reason)
    return $false
}
foreach ($id in ("$env:FF_PIDS" -split ',' | Where-Object { $_ })) { try { Wait-Process -Id ([int]$id) -Timeout 60 } catch {} }
$app = $env:FF_APP
if (Test-Path -LiteralPath $env:FF_OLD) { Remove-Item -LiteralPath $env:FF_OLD -Recurse -Force -ErrorAction SilentlyContinue }
$ok = $false
if (Move-Dir $app $env:FF_OLD) {
    if (Move-Dir $env:FF_NEW $app) { $ok = $true }
    elseif (-not (Move-Dir $env:FF_OLD $app)) { Log 'rollback failed' }
}
if ($ok) { Log 'installed' } else { Log 'not installed' }
if ($env:FF_RESTART -eq '1') { Start-Process -FilePath (Join-Path $app $env:FF_EXE) -WorkingDirectory $app }
if ($ok) { Remove-Item -LiteralPath $env:FF_OLD -Recurse -Force -ErrorAction SilentlyContinue }
`

/** Аргументы PowerShell: скрипт закодирован (-EncodedCommand) — ни кавычек, ни политики выполнения для файлов .ps1. */
function powershellArgs(script) {
    return ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')]
}

// =============================================================================
// Состояние в главном процессе
// =============================================================================

let state = { status: 'idle' }
let emit = () => undefined
let busy = false
let restartAfterInstall = false
let folderWarned = false

function supported() {
    return Boolean(app?.isPackaged) && process.platform === 'win32'
}

function paths() {
    const appDir = path.dirname(process.execPath)
    const work = path.join(app.getPath('userData'), 'update')
    return {
        appDir,
        exe: path.basename(process.execPath),
        stage: `${appDir}.update`,
        old: `${appDir}.old`,
        work,
        record: path.join(work, 'state.json'),
        log: path.join(work, 'update.log'),
    }
}

/** notice — показать уведомление в главном окне (скачано, обновлено, не удалось). */
function setState(next, notice = false) {
    state = next
    emit(state, notice)
}

function readJson(file) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf-8').replace(/^\uFEFF/, ''))
    } catch {
        return null
    }
}

function writeRecord(p, record) {
    fs.mkdirSync(p.work, { recursive: true })
    fs.writeFileSync(p.record, JSON.stringify(record))
}

/** Журнал последней попытки установки (скрипт пишет пару строк). */
function readLog(p) {
    try {
        return fs.readFileSync(p.log, 'utf-8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).join(' · ')
    } catch {
        return ''
    }
}

function powershell(script, env, options) {
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    // Рабочая папка — не папка программы: иначе её не переименовать
    return spawn(exe, powershellArgs(script), { env: { ...process.env, ...env }, cwd: paths().work, windowsHide: true, ...options })
}

function powershellDone(script, env) {
    return new Promise((resolve, reject) => {
        const child = powershell(script, env, { stdio: ['ignore', 'ignore', 'pipe'] })
        let stderr = ''
        child.stderr.on('data', (d) => (stderr += d))
        child.on('error', reject)
        child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(stderr.trim() || `PowerShell: код ${code}`))))
    })
}

/** Запуск программы: итог прошлой установки, скачанная, но не поставленная версия, хвосты. */
function resume() {
    const p = paths()
    fs.rm(p.old, { recursive: true, force: true }, () => undefined)
    const record = readJson(p.record)
    const staged = parseVersion(record?.version)
    const current = parseVersion(app.getVersion())
    if (staged && record.installing && !isNewer(staged, current)) {
        fs.rmSync(p.record, { force: true })
        setState({ status: 'updated', version: app.getVersion() }, true)
    } else if (staged && isNewer(staged, current) && fs.existsSync(path.join(p.stage, p.exe))) {
        // Не поставилась при закрытии — ещё раз при следующем; причина — в журнале скрипта
        const failed = record.installing ? readLog(p) || 'PowerShell не запустился' : undefined
        writeRecord(p, { version: record.version })
        setState({ status: 'ready', version: record.version, failed }, Boolean(failed))
    } else {
        fs.rmSync(p.record, { force: true })
        fs.rm(p.stage, { recursive: true, force: true }, () => undefined)
    }
}

/** Проверка и загрузка. manual — по кнопке: ошибки показываются; фоновая без сети молчит. */
async function check(manual) {
    if (!supported() || busy || state.status === 'ready') return state
    busy = true
    const p = paths()
    let phase = 'check'
    let version
    try {
        setState({ status: 'checking' })
        const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`, {
            headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'FieldForge' },
        })
        if (!res.ok) throw new Error(`GitHub: HTTP ${res.status}`)
        const update = pickUpdate(await res.json(), app.getVersion())
        if (!update) {
            setState({ status: 'latest', checkedAt: Date.now() })
            return state
        }
        version = update.version

        // Рядом с папкой программы должно быть можно писать — до загрузки 180 МБ
        phase = 'folder'
        fs.rmSync(p.stage, { recursive: true, force: true })
        fs.mkdirSync(p.stage)
        fs.mkdirSync(p.work, { recursive: true })

        phase = 'download'
        const zip = path.join(p.work, `FieldForge-${version}.zip`)
        let shown = -1
        await downloadVerified(net.fetch.bind(net), update, zip, (part) => {
            const percent = Math.floor(part * 100)
            if (percent !== shown) setState({ status: 'downloading', version, percent: (shown = percent) })
        })
        setState({ status: 'downloading', version, percent: 100, unpacking: true })
        await powershellDone(EXTRACT_PS, { FF_ZIP: zip, FF_DEST: p.stage })
        fs.rmSync(zip, { force: true })
        if (!fs.existsSync(path.join(p.stage, p.exe))) throw new Error(`в архиве нет ${p.exe}`)
        writeRecord(p, { version })
        setState({ status: 'ready', version }, true)
    } catch (e) {
        if (phase === 'download') fs.rm(p.stage, { recursive: true, force: true }, () => undefined)
        const detail = e instanceof Error ? e.message : String(e)
        // Нет прав на папку — сказать и в фоне (раз за сеанс): иначе обновления не дойдут никогда
        if (manual || phase === 'folder') {
            setState({ status: 'error', code: phase, detail, version }, !manual && !folderWarned)
            if (!manual) folderWarned = true
        } else setState({ status: 'idle' })
    } finally {
        busy = false
    }
    return state
}

/** Выход из программы: скачанная версия ставится после выхода, с перезапуском — если его просили. */
function installOnQuit(pids) {
    if (!supported() || state.status !== 'ready') return
    const p = paths()
    try {
        writeRecord(p, { version: state.version, installing: true })
        fs.rmSync(p.log, { force: true })
        const child = powershell(
            SWAP_PS,
            {
                FF_PIDS: pids.filter(Boolean).join(','),
                FF_APP: p.appDir,
                FF_NEW: p.stage,
                FF_OLD: p.old,
                FF_EXE: p.exe,
                FF_LOG: p.log,
                FF_RESTART: restartAfterInstall ? '1' : '0',
            },
            { detached: true, stdio: 'ignore' }
        )
        child.on('error', () => undefined)
        child.unref()
    } catch {
        // Не запустилось — при следующем запуске версия снова «скачана», с причиной
    }
}

/** emitter(state, notice) — разослать состояние окнам. Вызывать, когда главное окно загружено. */
function start(emitter) {
    emit = emitter
    if (!supported()) {
        state = { status: 'unsupported' }
        return
    }
    // Пауза — чтобы окно успело подписаться на уведомление «обновлено»
    setTimeout(() => {
        resume()
        setTimeout(() => void check(false), FIRST_CHECK_MS)
        setInterval(() => void check(false), CHECK_EVERY_MS)
    }, 3000)
}

module.exports = {
    start,
    check,
    installOnQuit,
    getState: () => state,
    requestRestart: (on) => {
        restartAfterInstall = on
    },
    // для самопроверки
    parseVersion,
    isNewer,
    pickUpdate,
    downloadVerified,
    powershellArgs,
    EXTRACT_PS,
    SWAP_PS,
}
