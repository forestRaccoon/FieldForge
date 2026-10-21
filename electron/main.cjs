// FieldForge для Windows: окно Electron и сервер приложения в дочернем процессе.
// Сервер — тот же scripts/serve.mjs, что `npm start`: пароль для сети, перезапуск из настроек работают как есть.
// Запускается на свободном порту под Node из Electron (ELECTRON_RUN_AS_NODE), данные — %APPDATA%\field-forge.
const { app, BrowserWindow, dialog, shell } = require('electron')
const { spawn, execFile } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const net = require('node:net')
const path = require('node:path')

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

app.on('second-instance', () => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
})

app.whenReady().then(async () => {
    try {
        const port = await freePort()
        startServer(port)
        win = new BrowserWindow({
            width: 1440,
            height: 900,
            title: 'FieldForge',
            icon: path.join(__dirname, 'icon.ico'),
            autoHideMenuBar: true,
            backgroundColor: '#0b0f17',
        })
        // Ссылки наружу (руководства, сайты производителей) — в браузере, не в окне приложения
        win.webContents.setWindowOpenHandler(({ url }) => {
            if (!url.startsWith(`http://127.0.0.1:${port}`)) void shell.openExternal(url)
            return { action: url.startsWith(`http://127.0.0.1:${port}`) ? 'allow' : 'deny' }
        })
        // Несохранённый проект: страница отменяет закрытие — спрашиваем её диалогом «Сохранить / Не сохранять / Отмена»
        win.webContents.on('will-prevent-unload', () => {
            win.webContents
                .executeJavaScript('window.fieldforgeConfirmClose ? window.fieldforgeConfirmClose() : true')
                .then((close) => {
                    if (!close || !win) return
                    win.destroy()
                    app.quit()
                })
                .catch(() => undefined)
        })
        win.on('closed', () => {
            win = null
        })
        // Пока Next готовится — заставка, а не пустое окно
        void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(SPLASH)}`)
        await waitReady(`http://127.0.0.1:${port}/`)
        await win.loadURL(`http://127.0.0.1:${port}/`)
    } catch (e) {
        dialog.showErrorBox('FieldForge', e instanceof Error ? e.message : String(e))
        app.quit()
    }
})

app.on('window-all-closed', () => app.quit())
app.on('before-quit', () => {
    quitting = true
    stopServer()
})
