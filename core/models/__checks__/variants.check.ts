// Самопроверка вариантов масштаба и заводских значений (по типоразмеру, шагу рампы): npx tsx core/models/__checks__/variants.check.ts
import assert from 'node:assert/strict'
import {
    getVariantResolution,
    parseProfileDocument,
    resolveParameter,
    type AttachedDevice,
    type Profile,
    type ProjectEnvironment,
} from '@core/models'
import type { ProtocolDriver, ReadOutcome, WriteOutcome } from '@core/protocols'
import { DeviceRuntime } from '@core/runtime/DeviceRuntime'
import { prepareWrites } from '@core/runtime/write'

const L = (s: string) => ({ ru: s, en: s })
const u16 = { kind: 'int', size: 2, signed: false }
const mb = (register: number) => ({ modbus: { area: 'holding', register } })

function profileWith(acc: object): unknown {
    return {
        schemaVersion: '2.0',
        id: '6f0c3f1a-1b2c-4d3e-8f40-5a6b7c8d9e01',
        code: 'acme.var',
        version: '1.0.0',
        vendor: 'ACME',
        model: 'VAR',
        type: L('VFD'),
        protocols: ['modbus-tcp'],
        defaults: { modbus: { slaveId: 1 } },
        configuration: {
            groups: [{ id: 'g', name: L('G') }],
            parameters: [
                { key: 'inr', group: 'g', name: L('Ramp increment'), address: mb(1), type: u16, access: 'rw', valueType: 'enum', values: { '0': L('0.01'), '1': L('0.1'), '2': L('1') } },
                { key: 'kw', group: 'g', name: L('Rating'), address: mb(2), type: u16, access: 'r', valueType: 'numeric', scale: 0.1 },
                { key: 'acc', group: 'g', name: L('Acceleration'), address: mb(3), type: u16, access: 'rw', valueType: 'numeric', ...acc },
            ],
        },
    }
}

const ACC = {
    scale: 0.1,
    unit: L('s'),
    variants: [
        { when: { inr: [0] }, scale: 0.01 },
        { when: { inr: [2] }, scale: 1 },
    ],
}

async function main() {
    // --- схема ---
    const parsed = parseProfileDocument(profileWith(ACC))
    assert.ok(parsed.ok, JSON.stringify(!parsed.ok && parsed.issues))
    const profile = parsed.profile

    const bad = parseProfileDocument(profileWith({ scale: 0.1, variants: [{ when: { nope: [1] }, scale: 1 }] }))
    assert.ok(!bad.ok && bad.issues.some((i) => /не найден/.test(i.message)), 'ссылка на несуществующий параметр')
    const self = parseProfileDocument(profileWith({ scale: 0.1, variants: [{ when: { acc: [1] }, scale: 1 }] }))
    assert.ok(!self.ok && self.issues.some((i) => /самого себя/.test(i.message)))
    const tooBig = parseProfileDocument(profileWith({ scale: 0.1, variants: [{ when: { inr: [2] }, scale: 1, max: 70000 }] }))
    assert.ok(!tooBig.ok && tooBig.issues.some((i) => i.path.includes('variants')), 'пределы варианта проверяются в его масштабе')

    // --- выбор варианта ---
    const acc = profile.configuration.parameters[2]
    const known = (values: Record<string, number>) => (k: string) => values[k]
    const unknown = resolveParameter(acc, known({}))
    assert.equal(unknown.valueType === 'numeric' && unknown.scale, 0.1, 'без источника — поля параметра')
    assert.deepEqual(getVariantResolution(unknown)?.missing, ['inr'])
    const fine = resolveParameter(acc, known({ inr: 0 }))
    assert.equal(fine.valueType === 'numeric' && fine.scale, 0.01)
    assert.equal(fine.valueType === 'numeric' && fine.unit?.en, 's', 'единица наследуется от параметра')
    assert.deepEqual(getVariantResolution(fine), { matched: 0, missing: [], sources: { inr: 0 } })
    const none = resolveParameter(acc, known({ inr: 1 }))
    assert.equal(none.valueType === 'numeric' && none.scale, 0.1, 'ни один вариант не подошёл — поля параметра')
    const range = parseProfileDocument(profileWith({ scale: 0.01, variants: [{ when: { kw: { min: 18, max: 160 } }, scale: 0.1 }] }))
    assert.ok(range.ok)
    const ranged = range.profile.configuration.parameters[2]
    assert.equal((resolveParameter(ranged, known({ kw: 22 })) as { scale?: number }).scale, 0.1)
    assert.equal((resolveParameter(ranged, known({ kw: 15 })) as { scale?: number }).scale, 0.01)

    // Заводское значение по модели: свой default у варианта, без совпадения — default параметра (или его нет)
    const byModel = parseProfileDocument(profileWith({ scale: 0.1, variants: [{ when: { kw: { max: 11 } }, default: 8 }, { when: { kw: { min: 15 } }, default: 4 }] }))
    assert.ok(byModel.ok)
    const carrier = byModel.profile.configuration.parameters[2]
    assert.equal((resolveParameter(carrier, known({ kw: 5.5 })) as { default?: number }).default, 8)
    assert.equal((resolveParameter(carrier, known({ kw: 30 })) as { default?: number }).default, 4)
    assert.equal((resolveParameter(carrier, known({})) as { default?: number }).default, undefined, 'мощность не прочитана — заводского нет')
    const badDefault = parseProfileDocument(profileWith({ scale: 0.1, max: 10, variants: [{ when: { kw: { min: 1 } }, default: 20 }] }))
    assert.ok(!badDefault.ok && badDefault.issues.some((i) => i.path.includes('variants')), 'default варианта — в его пределах')

    // --- рантайм: источник читается первым, смена источника пересчитывает значения ---
    const raw = new Map<number, number>([[1, 1], [2, 220], [3, 100]]) // INR = 0.1 с, ACC = 100 «сырых»
    const requests: string[][] = []
    const driver = {
        async readMany(_t: unknown, parameters: Profile['configuration']['parameters']) {
            requests.push(parameters.map((p) => p.key))
            const out = new Map<string, ReadOutcome>()
            for (const p of parameters) {
                const r = raw.get(p.address.modbus!.register)!
                out.set(p.key, { ok: true, value: p.valueType === 'numeric' ? Math.round(r * (p.scale ?? 1) * 1e6) / 1e6 : r })
            }
            return out
        },
        async writeMany(_t: unknown, items: Array<{ parameter: Profile['configuration']['parameters'][number]; value: number }>) {
            const out = new Map<string, WriteOutcome>()
            for (const { parameter: p, value } of items) {
                raw.set(p.address.modbus!.register, Math.round(value / (p.valueType === 'numeric' ? p.scale ?? 1 : 1)))
                out.set(p.key, { ok: true })
            }
            return out
        },
    } as unknown as ProtocolDriver
    const device = { id: 'd1', enabled: true, profileRef: 'acme.var@1.0.0', address: { slaveId: 1 }, values: {} } as unknown as AttachedDevice
    const env = { kind: 'modbus-tcp' } as unknown as ProjectEnvironment
    const rt = new DeviceRuntime(device, profile, env, { emit() {}, onConfigValueChanged() {}, getDriver: () => driver })

    const opts = { priority: 'user' as const }
    const first = await rt.read([rt.getParameter('acc')!], opts)
    assert.deepEqual(requests, [['inr'], ['acc']], 'сначала источник варианта')
    assert.equal(first.values.acc.value, 10, '100 × 0,1 с')

    raw.set(1, 0) // на устройстве шаг рампы сменили на 0,01 с
    const after = await rt.read([rt.getParameter('inr')!], opts)
    assert.equal(after.values.acc?.value, 1, 'то же сырое значение теперь означает 1,00 с')

    // Запись идёт в масштабе устройства: 2,5 с при шаге 0,01 → 250
    const { items, errors } = prepareWrites(rt, { acc: 2.5 }, false)
    assert.deepEqual(errors, {})
    await rt.write(items, opts)
    assert.equal(raw.get(3), 250)

    // Источник неизвестен (устройство не прочитано) — запись отклоняется, а не угадывает масштаб
    const blind = new DeviceRuntime(device, profile, env, { emit() {}, onConfigValueChanged() {}, getDriver: () => driver })
    const refused = prepareWrites(blind, { acc: 2.5 }, false)
    assert.equal(refused.items.length, 0)
    assert.equal(refused.errors.acc.params?.reason, 'scale-unknown')

    // Вариант только с заводским значением: масштаб не меняется — запись без прочитанного источника разрешена
    const dflt = parseProfileDocument(profileWith({ scale: 0.1, variants: [{ when: { kw: { min: 15 } }, default: 4 }] }))
    assert.ok(dflt.ok)
    const plain = new DeviceRuntime(device, dflt.profile, env, { emit() {}, onConfigValueChanged() {}, getDriver: () => driver })
    assert.deepEqual(prepareWrites(plain, { acc: 2.5 }, false).errors, {})

    console.log('variants: ok')
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
