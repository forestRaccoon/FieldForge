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

// Схемы шага: числа на графиках — numeric, выбор вариантов — enum; ключи схемы читаются при открытии
const withDiagrams = (diagrams: unknown[], roles?: object) => ({ steps: [{ id: 'limits', fields: ['accel_time'], diagrams }], roles })
const ramp = { kind: 'ramp', maxFrequency: 'max_frequency', accel: 'accel_time', decel: 'decel_time', stop: { key: 'control_place', coast: [1] } }
const drawn = parse(
    withDiagrams(
        [
            ramp,
            { kind: 'nameplate' },
            { kind: 'analog', label: 'AI1', unit: 'V', range: [0, 10], inputMin: 'accel_time', inputMax: 'decel_time', when: { control_place: [1] } },
            { kind: 'terminals', outputs: [{ label: 'R1', key: 'control_place' }] },
            {
                kind: 'source',
                key: 'control_place',
                terminals: [1],
                wiring: {
                    key: 'control_place',
                    common: 'COM',
                    inputs: [{ label: 'DI1', key: 'run_command' }],
                    twoWire: { values: [0], forward: { functions: [1] } },
                    threeWire: { values: [1], forward: 'DI2', stop: 'DI1' },
                },
            },
        ],
        { 'motor.ratedCurrent': 'motor_rated_current' }
    )
)
assert.ok(drawn.ok, JSON.stringify(!drawn.ok && drawn.issues))
const analog = drawn.profile.commissioning?.steps[0].diagrams?.[2]
assert.equal(analog?.kind === 'analog' && analog.output, 'percent', 'по умолчанию точки задания — в процентах')

assert.ok(messages(withDiagrams([{ ...ramp, accel: 'control_place' }])).some((m) => m.includes('должен быть numeric')))
assert.ok(messages(withDiagrams([{ ...ramp, decel: 'nope' }])).some((m) => m.includes('"nope" не найден')))
assert.ok(messages(withDiagrams([{ kind: 'nameplate' }])).some((m) => m.includes('роли motor')))
assert.ok(
    messages(withDiagrams([{ kind: 'analog', label: 'AI1', unit: 'V', range: [10, 0], inputMin: 'accel_time', inputMax: 'decel_time' }])).some(
        (m) => m.includes('нижняя граница')
    )
)
assert.ok(messages(withDiagrams([{ kind: 'terminals' }])).some((m) => m.includes('inputs и/или outputs')))
assert.ok(
    messages(
        withDiagrams([
            { kind: 'source', key: 'control_place', wiring: { key: 'control_place', common: 'COM', twoWire: { values: [0], forward: { functions: [1] } } } },
        ])
    ).some((m) => m.includes('wiring.inputs'))
)

// Режим, защиты, линия (на профиле GD350A: есть digits и linkValues): разряд — только у digits, скорость и формат — только с linkValues
const invt = JSON.parse(fs.readFileSync('examples/profiles/invt.gd350a@1.0.0.json', 'utf-8'))
const invtMessages = (diagrams: unknown[]) => {
    const r = parseProfileDocument({ ...invt, commissioning: { steps: [{ id: 'communication', fields: ['p14_00'], diagrams }] } })
    return r.ok ? [] : r.issues.map((i) => i.message)
}
const control = { kind: 'control', mode: { key: 'p00_00', vf: [2] } }
const protection = {
    kind: 'protection',
    items: [
        { what: 'inputPhase', key: 'p11_00', digit: 2, off: [0] },
        { what: 'link', key: 'p14_05', off: [1], timeout: 'p14_04', when: { p00_01: [2] } },
    ],
    reset: { count: 'p08_28', interval: 'p08_29' },
}
const link = { kind: 'link', address: 'p14_00', baudRate: 'p14_01', format: 'p14_02', timeout: 'p14_04', terminals: ['485+', '485-'] }
assert.deepEqual(invtMessages([control, protection, link]), [])
assert.ok(invtMessages([{ kind: 'control' }]).some((m) => m.includes('mode, load и/или motor')))
assert.ok(invtMessages([{ kind: 'protection' }]).some((m) => m.includes('items и/или reset')))
assert.ok(invtMessages([{ kind: 'protection', items: [{ what: 'link', key: 'p14_05', digit: 1 }] }]).some((m) => m.includes('не digits')))
assert.ok(invtMessages([{ kind: 'protection', reset: { interval: 'p08_29' } }]).some((m) => m.includes('count или enable')))
assert.ok(invtMessages([{ kind: 'protection', reset: { count: 'p14_05' } }]).some((m) => m.includes('должен быть numeric')))
assert.ok(invtMessages([{ ...link, baudRate: 'p00_01' }]).some((m) => m.includes('нет linkValues')))
assert.ok(invtMessages([{ ...link, address: 'p00_01' }]).some((m) => m.includes('должен быть numeric')))

console.log('commissioning schema: ok')
