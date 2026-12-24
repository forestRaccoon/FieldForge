// Самопроверка шаблонов конфигурации: npx tsx core/profiles/__checks__/templates.check.ts
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { parseProfileDocument } from '@core/models'
import {
    cleanTemplateValues,
    deleteTemplate,
    importTemplate,
    listTemplates,
    saveTemplate,
    toTemplateFile,
    updateTemplateMeta,
} from '@core/profiles/Templates'
import { packDirectory, withUploadedArchive } from '@core/system/archive'
import { analyzeProfilesArchive, applyProfilesArchive, summarizeProfilesArchive } from '@core/system/archiveImport'

// Папка данных читается при каждом обращении — временная папка действует для всей проверки
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-templates-'))
const DATA = process.env.DATA_DIR

const CODE = 'acme.bx-200'

async function main() {
    const modelDir = path.join(DATA, 'profiles', 'acme', 'bx-200')
    fs.mkdirSync(modelDir, { recursive: true })
    fs.copyFileSync('examples/profiles/acme.bx-200@1.0.0.json', path.join(modelDir, 'bx-200@1.0.0.json'))
    const parsed = parseProfileDocument(JSON.parse(fs.readFileSync('examples/profiles/acme.bx-200@1.0.0.json', 'utf-8')))
    assert.ok(parsed.ok)
    const profile = parsed.profile

    // Остаются только параметры configuration, отличающиеся от значений по умолчанию
    const pump = await saveTemplate(CODE, profile, {
        name: 'Насос ХВС',
        profileVersion: '1.0.0',
        values: { motor_rated_current: 22.5, max_frequency: 50, accel_time: 5, output_current: 3, unknown: 1 },
    })
    assert.deepEqual(pump.values, { motor_rated_current: 22.5, accel_time: 5 })

    // Параметр связи (адрес, скорость, сеть) в шаблон не попадает: у каждого устройства свой
    const withLink = {
        ...profile,
        configuration: {
            ...profile.configuration,
            parameters: profile.configuration.parameters.map((p) => (p.key === 'accel_time' ? { ...p, connection: true } : p)),
        },
    }
    assert.deepEqual(cleanTemplateValues(withLink, { motor_rated_current: 22.5, accel_time: 5 }), { motor_rated_current: 22.5 })

    // Команда (сброс к заводским) в шаблон не попадает: запись шаблона сбросила бы привод
    const withAction = {
        ...profile,
        configuration: {
            ...profile.configuration,
            parameters: profile.configuration.parameters.map((p) => (p.key === 'control_place' ? { ...p, action: true } : p)),
        },
    }
    assert.deepEqual(cleanTemplateValues(withAction, { motor_rated_current: 22.5, control_place: 3 }), { motor_rated_current: 22.5 })

    // Недопустимое значение — ошибка, а не молчаливый пропуск
    await assert.rejects(saveTemplate(CODE, profile, { name: 'Плохой', profileVersion: '1.0.0', values: { max_frequency: 9999 } }), /Недопустимые/)

    // Имя занято (без учёта регистра) — conflict; с overwrite — тот же id, новые значения
    await assert.rejects(saveTemplate(CODE, profile, { name: 'насос хвс', profileVersion: '1.0.0', values: { accel_time: 7 } }), /уже есть/)
    const replaced = await saveTemplate(CODE, profile, { name: 'насос хвс', profileVersion: '1.0.0', values: { accel_time: 7 }, overwrite: true })
    assert.equal(replaced.id, pump.id)
    assert.deepEqual(replaced.values, { accel_time: 7 })

    // Переименование в занятое имя — conflict
    const fan = await saveTemplate(CODE, profile, { name: 'Вентилятор', profileVersion: '1.0.0', values: { decel_time: 20 } })
    await assert.rejects(updateTemplateMeta(CODE, fan.id, { name: 'НАСОС ХВС' }), /уже есть/)
    assert.equal((await updateTemplateMeta(CODE, fan.id, { description: 'ПВ-1' })).description, 'ПВ-1')

    // Файл экспорта → импорт после удаления
    const file = toTemplateFile(CODE, fan)
    await deleteTemplate(CODE, fan.id)
    assert.equal((await listTemplates(CODE)).length, 1)
    await importTemplate(CODE, profile, JSON.parse(JSON.stringify(file)), false)
    assert.deepEqual((await listTemplates(CODE)).map((t) => t.name), ['Вентилятор', 'насос хвс'])

    // Архив каталога: шаблоны уходят вместе с профилем и возвращаются при импорте
    const zip = path.join(DATA, 'catalog.zip')
    const stream = packDirectory({ sourceDir: path.join(DATA, 'profiles'), rootFolder: 'profiles', archiveName: 'check' })
    fs.writeFileSync(zip, Buffer.from(await new Response(stream).arrayBuffer()))
    await deleteTemplate(CODE, fan.id)
    const result = await withUploadedArchive((await fs.openAsBlob(zip)).stream(), async (archive, staging) => {
        const analysis = await analyzeProfilesArchive(archive, staging)
        const summary = summarizeProfilesArchive(analysis)
        const templates = summary.items.filter((i) => i.kind === 'template').map((i) => [i.name, i.status])
        await applyProfilesArchive(analysis, { overwrite: true })
        return templates
    })
    assert.deepEqual(result.sort(), [['Вентилятор', 'new'], ['насос хвс', 'same']])
    assert.equal((await listTemplates(CODE)).length, 2)

    fs.rmSync(DATA, { recursive: true, force: true })
    console.log('templates: ok')
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
