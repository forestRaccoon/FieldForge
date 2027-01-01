// Все проверки одной командой: типы, линтер, самопроверки __checks__. npm run check
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.dirname(import.meta.dirname)
const bin = (p) => path.join(root, 'node_modules', p)
const run = (label, args) => {
    const r = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' })
    console.log(r.status === 0 ? `ok    ${label}` : `FAIL  ${label}`)
    return r.status === 0
}

const checks = ['components', 'core', 'lib', 'electron'].flatMap((dir) =>
    fs
        .readdirSync(path.join(root, dir), { recursive: true })
        .filter((f) => /(^|[\\/])__checks__[\\/][^\\/]+\.check\.(ts|cjs)$/.test(f))
        .map((f) => path.join(dir, f))
)

let ok = run('tsc', [bin('typescript/bin/tsc'), '--noEmit'])
ok = run('eslint', [bin('eslint/bin/eslint.js'), '.']) && ok
for (const f of checks.sort()) ok = run(f, f.endsWith('.cjs') ? [f] : [bin('tsx/dist/cli.mjs'), f]) && ok
console.log(ok ? `\nВсё прошло, самопроверок: ${checks.length}` : '\nЕсть ошибки')
process.exit(ok ? 0 : 1)
