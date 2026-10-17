#!/usr/bin/env node
// Запуск Next.js с адресом прослушивания из настроек приложения:
//   networkAccess: false — 127.0.0.1, порт недоступен с других компьютеров;
//   networkAccess: true  — 0.0.0.0, приложение видно в локальной сети.
// Сервер завершается с кодом 75, когда настройку поменяли, — запускаем заново с новым адресом.
//   node scripts/serve.mjs dev|start [аргументы next]
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const RESTART_CODE = 75
const [mode = 'dev', ...extra] = process.argv.slice(2)
const nextBin = createRequire(import.meta.url).resolve('next/dist/bin/next')

/** Та же папка данных, что в core/config/paths.ts. */
function dataDir() {
    if (process.env.DATA_DIR) return path.resolve(process.env.DATA_DIR)
    if (mode === 'dev') return path.join(process.cwd(), 'data')
    if (process.platform === 'win32') {
        return path.join(process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'), 'field-forge')
    }
    if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'field-forge')
    return path.join(os.homedir(), '.config', 'field-forge')
}

function networkAccess() {
    try {
        return JSON.parse(fs.readFileSync(path.join(dataDir(), 'settings.json'), 'utf-8')).networkAccess === true
    } catch {
        return false // нет файла или он повреждён — безопасный вариант: только этот компьютер
    }
}

let child = null
for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => (child ? child.kill(signal) : process.exit(0)))
}

function run() {
    const network = networkAccess()
    const host = network ? '0.0.0.0' : '127.0.0.1'
    console.log(`[FieldForge] ${network ? 'Доступ из локальной сети: включён' : 'Доступ только с этого компьютера'} (${host})`)
    child = spawn(process.execPath, [nextBin, mode, '-H', host, ...extra], {
        stdio: 'inherit',
        env: { ...process.env, FIELDFORGE_LAUNCHER: '1', FIELDFORGE_NETWORK: network ? '1' : '0' },
    })
    child.on('exit', (code, signal) => {
        child = null
        if (code === RESTART_CODE) run()
        else process.exit(signal ? 0 : code ?? 0)
    })
}

run()
