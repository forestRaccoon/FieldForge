// Самопроверка руководств PDF: npx tsx core/profiles/__checks__/manuals.check.ts
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { versionInRange } from '@core/models'
import { addManual, deleteManual, getManualFilePath, listManuals, replaceManualFile, updateManualMeta } from '@core/profiles/Manuals'

// Папка данных читается при каждом обращении — временная папка действует для всей проверки
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-manuals-'))

async function main() {

    const CODE = 'acme.bx-200'
    const pdf = (text: string) => new Blob([`%PDF-1.7\n${text}`]).stream() as ReadableStream<Uint8Array>

    // Два руководства: старое для 1.0.0–1.2.0, новое с 1.3.0
    const old = await addManual(CODE, pdf('old'), 'BX-200 rev A.pdf', { fromVersion: '1.0.0', toVersion: '1.2.0' })
    const next = await addManual(CODE, pdf('new manual'), 'bx200_revB', { title: 'Rev B', fromVersion: '1.3.0', toVersion: null })
    assert.equal(next.fileName, 'bx200_revB.pdf')
    assert.equal((await listManuals(CODE)).length, 2)

    const covering = async (v: string) =>
        (await listManuals(CODE)).filter((m) => versionInRange(v, m.fromVersion, m.toVersion)).map((m) => m.id)
    assert.deepEqual(await covering('1.1.0'), [old.id])
    assert.deepEqual(await covering('1.3.0'), [next.id])
    assert.deepEqual(await covering('2.0.0'), [next.id])

    // Не PDF — отказ, временный файл не остаётся
    await assert.rejects(addManual(CODE, new Blob(['hello']).stream() as ReadableStream<Uint8Array>, 'x.pdf', {}), /не является PDF/)
    assert.equal((await listManuals(CODE)).length, 2)
    assert.deepEqual(fs.readdirSync(path.dirname(getManualFilePath(CODE, old.id))).filter((f) => f.endsWith('.tmp')), [])

    // Замена файла сохраняет диапазон версий и название
    const replaced = await replaceManualFile(CODE, next.id, pdf('new manual, fixed'), 'revB-2.pdf')
    assert.equal(replaced.title, 'Rev B')
    assert.equal(replaced.fromVersion, '1.3.0')
    assert.equal(fs.readFileSync(getManualFilePath(CODE, next.id), 'utf-8'), '%PDF-1.7\nnew manual, fixed')

    // Диапазон: начало больше конца — отказ; снятие границы — null
    await assert.rejects(updateManualMeta(CODE, old.id, { fromVersion: '2.0.0' }), /больше конечной/)
    assert.equal((await updateManualMeta(CODE, old.id, { toVersion: null })).toVersion, null)

    // Удаление убирает и запись, и файл
    await deleteManual(CODE, old.id)
    assert.equal(fs.existsSync(getManualFilePath(CODE, old.id)), false)
    assert.deepEqual((await listManuals(CODE)).map((m) => m.id), [next.id])

    fs.rmSync(process.env.DATA_DIR!, { recursive: true, force: true })
    console.log('manuals: ok')
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
