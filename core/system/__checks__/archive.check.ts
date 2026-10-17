// Самопроверка архива профилей с руководствами: npx tsx core/system/__checks__/archive.check.ts
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import yazl from 'yazl'

import { addManual, getManualFilePath, listManuals, deleteManual, updateManualMeta } from '@core/profiles/Manuals'
import { packDirectory, withUploadedArchive } from '@core/system/archive'
import { analyzeProfilesArchive, applyProfilesArchive, summarizeProfilesArchive } from '@core/system/archiveImport'

// Папка данных читается при каждом обращении — временная папка действует для всей проверки
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-archive-'))
const DATA = process.env.DATA_DIR

const CODE = 'acme.bx-200'

/** Архив из файла — как тело запроса: поток на диск, распаковка, анализ и (по желанию) применение. */
async function importZip(zipPath: string, apply = false) {
    const body = (await fs.openAsBlob(zipPath)).stream()
    return withUploadedArchive(body, async (archive, staging) => {
        const analysis = await analyzeProfilesArchive(archive, staging)
        return { summary: summarizeProfilesArchive(analysis), result: apply ? await applyProfilesArchive(analysis, { overwrite: true }) : null }
    })
}

async function exportZip(file: string) {
    const stream = packDirectory({ sourceDir: path.join(DATA, 'profiles'), rootFolder: 'profiles', archiveName: 'check' })
    fs.writeFileSync(file, Buffer.from(await new Response(stream).arrayBuffer()))
}

function zipOf(file: string, entries: Record<string, string>) {
    const zip = new yazl.ZipFile()
    for (const [name, text] of Object.entries(entries)) zip.addBuffer(Buffer.from(text), name)
    zip.end()
    return new Promise<void>((resolve, reject) =>
        (zip.outputStream as Readable).pipe(fs.createWriteStream(file)).on('finish', resolve).on('error', reject)
    )
}

async function main() {
    const modelDir = path.join(DATA, 'profiles', 'acme', 'bx-200')
    fs.mkdirSync(modelDir, { recursive: true })
    fs.copyFileSync('examples/profiles/acme.bx-200@1.0.0.json', path.join(modelDir, 'bx-200@1.0.0.json'))

    // Руководство лежит в папке модели
    const pdfText = `%PDF-1.7\n${'x'.repeat(100_000)}`
    const manual = await addManual(CODE, new Blob([pdfText]).stream() as ReadableStream<Uint8Array>, 'BX-200.pdf', { fromVersion: '1.0.0' })
    assert.equal(path.dirname(getManualFilePath(CODE, manual.id)), path.join(modelDir, '_manuals'))

    // Экспорт → архив содержит профиль и руководство
    const zip = path.join(DATA, 'export.zip')
    await exportZip(zip)
    const same = await importZip(zip)
    const kinds = Object.fromEntries(same.summary.items.map((i) => [i.kind, i.status]))
    assert.deepEqual(kinds, { profile: 'same', manual: 'same' })
    assert.equal(same.summary.canApply, false)

    // Удалили локально → импорт возвращает файл и запись
    await deleteManual(CODE, manual.id)
    const restored = await importZip(zip, true)
    assert.equal(restored.summary.items.find((i) => i.kind === 'manual')?.status, 'new')
    assert.equal(restored.result?.added, 1)
    assert.equal(fs.readFileSync(getManualFilePath(CODE, manual.id), 'utf-8'), pdfText)
    assert.deepEqual(await listManuals(CODE), [manual])

    // Изменили диапазон локально → «отличается», импорт с перезаписью возвращает архивный
    await updateManualMeta(CODE, manual.id, { fromVersion: null })
    const changed = await importZip(zip, true)
    assert.equal(changed.summary.items.find((i) => i.kind === 'manual')?.status, 'different')
    assert.equal((await listManuals(CODE))[0].fromVersion, '1.0.0')

    // Временные папки импорта не остаются
    assert.deepEqual(fs.readdirSync(DATA).filter((f) => f.startsWith('.import-')), [])

    // Запись индекса без PDF, не-PDF, руководство к модели без профилей — ошибки
    const id = '11111111-1111-4111-8111-111111111111'
    const index = (fileName: string) =>
        JSON.stringify({ manuals: [{ id, title: '', fileName, size: 1, uploadedAt: new Date().toISOString(), fromVersion: null, toVersion: null }] })
    const bad = path.join(DATA, 'bad.zip')
    await zipOf(bad, { 'profiles/acme/bx-200/_manuals/index.json': index('a.pdf') })
    assert.match((await importZip(bad)).summary.items[0].message ?? '', /нет в архиве/)
    await zipOf(bad, { 'profiles/acme/bx-200/_manuals/index.json': index('a.pdf'), [`profiles/acme/bx-200/_manuals/${id}.pdf`]: 'hello' })
    assert.match((await importZip(bad)).summary.items[0].message ?? '', /не является PDF/)
    await zipOf(bad, { 'profiles/acme/nope/_manuals/index.json': index('a.pdf'), [`profiles/acme/nope/_manuals/${id}.pdf`]: '%PDF-1.4' })
    const orphan = (await importZip(bad)).summary
    assert.equal(orphan.items[0].status, 'invalid')
    assert.equal(orphan.canApply, false)

    fs.rmSync(DATA, { recursive: true, force: true })
    console.log('archive: ok')
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
