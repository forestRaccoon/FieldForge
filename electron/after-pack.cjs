// Шаг electron-builder после копирования файлов (до zip): исходники, которые лежат в пакете как есть, —
// сервер, вход по паролю, главный процесс окна — сжимаются esbuild: без комментариев, с короткими именами.
// Сборка Next уже минифицирована; карты исходников и описания типов исключены в "files" (package.json).
const fs = require('node:fs')
const path = require('node:path')
const esbuild = require('esbuild')

const BANNER = '/*! FieldForge © 2026 Фомичев Дмитрий. Все права защищены. См. LICENSE.txt */'

exports.default = async function afterPack(context) {
    const app = path.join(context.appOutDir, 'resources', 'app')
    const files = [
        ...fs.readdirSync(path.join(app, 'scripts')).filter((f) => f.endsWith('.mjs')).map((f) => path.join(app, 'scripts', f)),
        ...['main.cjs', 'updater.cjs', 'preload.cjs'].map((f) => path.join(app, 'electron', f)),
    ]
    for (const file of files) {
        const source = fs.readFileSync(file, 'utf-8').replace(/^#!.*\n/, '')
        const { code } = await esbuild.transform(source, {
            minify: true,
            format: file.endsWith('.mjs') ? 'esm' : 'cjs',
            platform: 'node',
            target: 'node20',
            legalComments: 'none',
            banner: BANNER,
        })
        fs.writeFileSync(file, code)
    }
    console.log(`  • afterPack: минифицировано файлов: ${files.length}`)
}
