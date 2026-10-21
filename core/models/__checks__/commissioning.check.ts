// Самопроверка блока быстрого запуска в профиле: npx tsx core/models/__checks__/commissioning.check.ts
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { parseProfileDocument } from '@core/models'

const base = JSON.parse(fs.readFileSync('examples/profiles/acme.bx-200@1.0.0.json', 'utf-8'))
const parse = (commissioning: unknown) => parseProfileDocument({ ...base, commissioning })
const messages = (commissioning: unknown) => {
    const r = parse(commissioning)
    return r.ok ? [] : r.issues.map((i) => i.message)
}

// Шаги из приложения, условие по enum, пресет по полям шага, роль на числовом параметре
const good = parse({
    steps: [
        { id: 'motor', fields: ['motor_rated_current', 'max_frequency'] },
        {
            id: 'limits',
            fields: ['accel_time', { key: 'decel_time', when: { control_place: [1] } }],
            presets: [{ label: { ru: 'Быстро', en: 'Fast' }, values: { accel_time: 2, decel_time: 2 } }],
        },
    ],
    roles: { 'motor.ratedCurrent': 'motor_rated_current' },
})
assert.ok(good.ok, JSON.stringify(!good.ok && good.issues))
assert.equal(good.profile.commissioning?.steps.length, 2)

// Профиль без мастера — как раньше
assert.ok(parseProfileDocument(base).ok)

const one = (fields: unknown[], extra: object = {}) => ({ steps: [{ id: 'motor', fields, ...extra }] })
assert.ok(messages(one(['nope'])).some((m) => m.includes('"nope" не найден')))
assert.ok(messages(one(['output_frequency'])).some((m) => m.includes('не из конфигурации')))
assert.ok(messages(one([{ key: 'accel_time', when: { device_model: ['x'] } }])).length > 0, 'условие только по числам')
assert.ok(messages(one([{ key: 'accel_time', when: { device_model: [1] } }])).some((m) => m.includes('должен быть числовым')))
assert.ok(
    messages(one(['accel_time'], { presets: [{ label: { ru: 'a', en: 'a' }, values: { decel_time: 1 } }] })).some((m) =>
        m.includes('не входит в поля шага')
    )
)
assert.ok(messages({ steps: [{ id: 'custom', fields: ['accel_time'] }] }).some((m) => m.includes('нужен title')))
assert.ok(
    messages({ steps: [{ id: 'motor', fields: ['accel_time'] }, { id: 'limits', fields: ['accel_time'] }] }).some((m) =>
        m.includes('уже есть в шаге')
    )
)
assert.ok(messages({ steps: [{ id: 'motor', fields: ['accel_time'] }], roles: { 'motor.ratedSpeed': 'control_place' } }).some((m) => m.includes('numeric')))

console.log('commissioning schema: ok')
