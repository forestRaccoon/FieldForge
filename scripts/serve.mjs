#!/usr/bin/env node
// Запуск Next.js с адресом прослушивания из настроек приложения:
//   networkAccess: false — 127.0.0.1, порт недоступен с других компьютеров;
//   networkAccess: true  — 0.0.0.0, приложение видно в локальной сети.
// Когда настройку поменяли, сервер создаёт метку data/.restart и завершается — запускаем заново с новым адресом.
// Метка, а не код выхода: код теряется, если сервер завершает дочерний процесс Next (так делает `next dev`).
//   node scripts/serve.mjs dev|start [-p порт]
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDir } from './data-dir.mjs'

const [mode = 'dev', ...extra] = process.argv.slice(2)
const server = fileURLToPath(new URL('./server.mjs', import.meta.url))

function networkAccess() {
    try {
        return JSON.parse(fs.readFileSync(path.join(dataDir(mode), 'settings.json'), 'utf-8')).networkAccess === true
    } catch {
        return false // нет файла или он повреждён — безопасный вариант: только этот компьютер
    }
}

const restartMarker = path.join(dataDir(mode), '.restart')

let child = null
let stopping = false
for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
        stopping = true
        child ? child.kill(signal) : process.exit(0)
    })
}

function run() {
    fs.rmSync(restartMarker, { force: true })
    const network = networkAccess()
    const host = network ? '0.0.0.0' : '127.0.0.1'
    console.log(`[FieldForge] ${network ? 'Доступ из локальной сети: включён' : 'Доступ только с этого компьютера'} (${host})`)
    child = spawn(process.execPath, [server, mode, '-H', host, ...extra], {
        stdio: 'inherit',
        env: { ...process.env, FIELDFORGE_LAUNCHER: '1', FIELDFORGE_NETWORK: network ? '1' : '0' },
    })
    child.on('exit', (code, signal) => {
        child = null
        if (!stopping && fs.existsSync(restartMarker)) run()
        else process.exit(signal ? 0 : code ?? 0)
    })
}

run()
