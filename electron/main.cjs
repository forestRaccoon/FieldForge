// FieldForge для Windows: окно Electron и сервер приложения в дочернем процессе.
// Сервер — тот же scripts/serve.mjs, что `npm start`: пароль для сети, перезапуск из настроек работают как есть.
// Запускается на свободном порту под Node из Electron (ELECTRON_RUN_AS_NODE), данные — %APPDATA%\field-forge.
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron')
const { spawn, execFile } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const net = require('node:net')
const path = require('node:path')
const updater = require('./updater.cjs')

const START_TIMEOUT_MS = 90_000
const SPLASH = `<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0b0f17;color:#94a3b8;
font:15px system-ui,sans-serif">Запуск FieldForge…</body>`

let server = null
let win = null
let quitting = false

// Второй запуск — показываем уже открытое окно, а не поднимаем второй сервер на тот же COM-порт
if (!app.requestSingleInstanceLock()) app.quit()

function freePort() {
    return new Promise((resolve, reject) => {
        const s = net.createServer()
        s.once('error', reject)
        s.listen(0, '127.0.0.1', () => {
            const { port } = s.address()
            s.close(() => resolve(port))
        })
    })
}

/** Сервер ответил на запрос — Next готов (первый ответ после prepare может занять десятки секунд). */
function waitReady(url) {
    const deadline = Date.now() + START_TIMEOUT_MS
    return new Promise((resolve, reject) => {
        const attempt = () => {
            const req = http.get(url, (res) => {
                res.resume()
                resolve()
            })
            req.on('error', () => {
                if (!server || server.exitCode !== null) return reject(new Error('Сервер приложения не запустился'))
                if (Date.now() > deadline) return reject(new Error('Сервер приложения не ответил за 90 секунд'))
                setTimeout(attempt, 300)
            })
        }
        attempt()
    })
}

function startServer(port) {
    const root = app.getAppPath()
    const logDir = path.join(app.getPath('userData'), 'logs')
    fs.mkdirSync(logDir, { recursive: true })
    const log = fs.openSync(path.join(logDir, 'server.log'), 'w')
    server = spawn(process.execPath, [path.join(root, 'scripts', 'serve.mjs'), 'start', '-p', String(port)], {
        cwd: root,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_ENV: 'production' },
        stdio: ['ignore', log, log],
        windowsHide: true,
    })
    server.on('exit', (code) => {
        server = null
        if (quitting) return
        dialog.showErrorBox('FieldForge', `Сервер приложения остановился (код ${code}). Журнал: ${path.join(logDir, 'server.log')}`)
        app.quit()
    })
}

/** На Windows kill() не доходит до обработчика в serve.mjs — завершаем всё дерево, иначе Next держит порт и COM-порт. */
function stopServer() {
    if (!server) return
    if (process.platform === 'win32') execFile('taskkill', ['/pid', String(server.pid), '/T', '/F'])
    else server.kill('SIGTERM')
}

const WINDOW_OPTIONS = {
    width: 1440,
    height: 900,
    title: 'FieldForge',
    icon: path.join(__dirname, 'icon.ico'),
    autoHideMenuBar: true,
    backgroundColor: '#0b0f17',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs') },
}

let origin = null
let quitConfirmed = false

app.on('second-instance', () => {
    const w = win ?? BrowserWindow.getAllWindows()[0]
    if (!w) return
    if (w.isMinimized()) w.restore()
    w.focus()
})

/** Окно приложения: главное или проект «в новом окне» (window.open со своей страницы). */
function setupWindow(w) {
    // Ссылки наружу (руководства, сайты производителей) — в браузере; свои страницы — в новом окне приложения
    w.webContents.setWindowOpenHandler(({ url }) => {
        if (!origin || !url.startsWith(origin)) {
            void shell.openExternal(url)
            return { action: 'deny' }
        }
        return { action: 'allow', overrideBrowserWindowOptions: WINDOW_OPTIONS }
    })
    w.webContents.on('did-create-window', (child) => setupWindow(child))
    // Несохранённый проект: страница отменяет закрытие — спрашиваем её диалогом «Сохранить / Не сохранять / Отмена»
    w.webContents.on('will-prevent-unload', () => {
        w.webContents
            .executeJavaScript('window.fieldforgeConfirmClose ? window.fieldforgeConfirmClose() : true')
            .then((close) => {
                if (close && !w.isDestroyed()) w.destroy()
                // Закрытие отменили — «перезапустить для обновления» тоже
                if (!close) updater.requestRestart(false)
            })
            .catch(() => undefined)
    })
}

/** Запрос к своему серверу (с ПК — без входа по паролю). */
async function serverApi(method, route, projectId) {
    const headers = { 'X-FieldForge': '1', 'Content-Type': 'application/json' }
    if (projectId) headers['X-Project-Id'] = projectId
    const res = await fetch(`${origin}${route}`, { method, headers, body: method === 'GET' ? undefined : '{}' })
    return (await res.json())?.data
}

/**
 * Окна закрыты, но в фоне могут остаться несохранённые проекты (открытые раньше в других окнах):
 * сохранить, выйти без сохранения или остаться. false — остаться.
 */
async function confirmQuit() {
    let dirty = []
    try {
        dirty = ((await serverApi('GET', '/api/runtime'))?.open ?? []).filter((p) => p.dirty)
    } catch {
        return true
    }
    if (dirty.length === 0) return true
    const { response } = await dialog.showMessageBox({
        type: 'warning',
        title: 'FieldForge',
        message: 'Есть несохранённые проекты',
        detail: dirty.map((p) => `• ${p.name}`).join('\n'),
        buttons: ['Сохранить и выйти', 'Выйти без сохранения', 'Отмена'],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
    })
    if (response === 2) return false
    if (response === 0) {
        for (const p of dirty) await serverApi('POST', '/api/runtime/save', p.projectId).catch(() => undefined)
    }
    return true
}

// --- обновление (electron/updater.cjs): страницы спрашивают через electron/preload.cjs ---

/** Запрос только со своих страниц: окно, ушедшее по ссылке на чужой сайт, мостом не воспользуется. */
function trusted(event) {
    return Boolean(origin) && (event.senderFrame?.url ?? '').startsWith(origin)
}

ipcMain.handle('update:get', (e) => (trusted(e) ? updater.getState() : null))
ipcMain.handle('update:check', (e) => (trusted(e) ? updater.check(true) : null))
ipcMain.handle('update:restart', (e) => {
    if (!trusted(e) || updater.getState().status !== 'ready') return false
    updater.requestRestart(true)
    // Как будто окна закрыл пользователь: несохранённое спросит каждое окно, потом — фоновые проекты (before-quit)
    for (const w of BrowserWindow.getAllWindows()) w.close()
    return true
})

function sendUpdate(state, notice) {
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send('update:state', state)
    if (notice) (win ?? BrowserWindow.getAllWindows()[0])?.webContents.send('update:notice', state)
}

async function createMainWindow() {
    win = new BrowserWindow(WINDOW_OPTIONS)
    setupWindow(win)
    win.on('closed', () => {
        win = null
    })
    if (origin) {
        await win.loadURL(`${origin}/`)
        return
    }
    // Пока Next готовится — заставка, а не пустое окно
    void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(SPLASH)}`)
}

app.whenReady().then(async () => {
    try {
        const port = await freePort()
        startServer(port)
        await createMainWindow()
        await waitReady(`http://127.0.0.1:${port}/`)
        origin = `http://127.0.0.1:${port}`
        await win?.loadURL(`${origin}/`)
        updater.start(sendUpdate)
    } catch (e) {
        dialog.showErrorBox('FieldForge', e instanceof Error ? e.message : String(e))
        quitConfirmed = true
        app.quit()
    }
})

app.on('window-all-closed', () => app.quit())
app.on('before-quit', (e) => {
    if (quitConfirmed || !origin || !server) {
        quitting = true
        stopServer()
        return
    }
    e.preventDefault()
    void confirmQuit().then((ok) => {
        if (ok) {
            quitConfirmed = true
            app.quit()
        } else {
            updater.requestRestart(false)
            if (BrowserWindow.getAllWindows().length === 0) void createMainWindow()
        }
    })
})

// Окна закрыты, выход решён: скачанное обновление ставится после выхода (ждёт и сервер — он держит файлы программы)
app.on('will-quit', () => updater.installOnQuit([process.pid, server?.pid]))
