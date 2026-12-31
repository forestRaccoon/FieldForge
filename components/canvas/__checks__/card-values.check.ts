// Самопроверка значений на карточке устройства: npx tsx components/canvas/__checks__/card-values.check.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ProfileSchema } from '@core/models'
import { getCardRows } from '@components/canvas/card-values'

const profile = ProfileSchema.parse(JSON.parse(readFileSync('examples/profiles/acme.bx-200@1.0.0.json', 'utf-8')))
const at = '2026-12-31T00:00:00.000Z'
// Четыре избранных: на карточку идут первые три
const device = { favorites: ['output_frequency', 'max_frequency', 'motor_rated_current', 'run_state'], values: { motor_rated_current: 38 } }

// Без связи: мониторинг — «—», настройка без проекта — по умолчанию, из проекта — проектное
let rows = getCardRows(profile, device, { output_frequency: { value: 48.2, at } }, undefined, false, 'ru')
assert.deepEqual(rows.map((r) => r.key), ['output_frequency', 'max_frequency', 'motor_rated_current'])
assert.deepEqual(rows.map((r) => r.tone), ['none', 'default', 'project'])
assert.equal(rows[0].text, '—')
assert.equal(rows[0].label, 'Выходная частота')
assert.match(rows[1].text, /^50(\.0+)? Гц$/)

// Устройство отвечает: прочитанное; правка важнее прочитанного — её и покажет карточка
rows = getCardRows(profile, device, { output_frequency: { value: 48.2, at }, max_frequency: { value: 50, at } }, { max_frequency: 60 }, true, 'ru')
assert.deepEqual(rows.map((r) => r.tone), ['live', 'edit', 'project'])
assert.match(rows[0].text, /^48\.2/)
assert.match(rows[1].text, /^60/)

// Ключа нет в профиле — строка пропускается, а не ломает карточку
assert.equal(getCardRows(profile, { favorites: ['nope'], values: {} }, undefined, undefined, true, 'ru').length, 0)

console.log('card-values.check: ok')
