// Самопроверка аварии (status.fault), защиты и прогресса записи. npx tsx core/runtime/__checks__/fault.check.ts
import assert from 'node:assert/strict'
import { EnvironmentSchema, parseProfileDocument, type AttachedDevice } from '@core/models'
import type { ProtocolDriver, ReadOutcome, RequestOptions, WriteOutcome } from '@core/protocols'
import type { DeviceRuntime } from '@core/runtime/DeviceRuntime'
import { EnvironmentRuntime } from '@core/runtime/EnvironmentRuntime'
import type { RuntimeEvent } from '@core/runtime/types'
import { prepareWrites } from '@core/runtime/write'

const L = (s: string) => ({ ru: s, en: s })
const u16 = { kind: 'int', size: 2, signed: false }
const param = (key: string, register: number, access = 'r') => ({
    key, group: 'g', name: L(key), address: { modbus: { area: 'holding', register } }, type: u16, access, valueType: 'numeric',
})

async function main() {
    const parsed = parseProfileDocument({
        schemaVersion: '2.0', id: '6f0c3f1a-1b2c-4d3e-8f40-5a6b7c8d9e03', code: 'acme.fault', version: '1.0.0', vendor: 'ACME', model: 'F',
        type: L('VFD'), protocols: ['modbus-tcp'], defaults: { modbus: { slaveId: 1 } },
        status: { source: 'state', mode: 'value', data: [1], fault: { source: 'state', mode: 'value', data: [4], code: 'err' } },
        monitoring: { groups: [{ id: 'g', name: L('G') }], parameters: [param('state', 1), param('err', 2)] },
        configuration: {
            groups: [{ id: 'g', name: L('G') }],
            parameters: [
                param('a', 10, 'rw'), param('b', 11, 'rw'), param('c', 12, 'rw'),
                { ...param('motor', 13, 'rw'), editMode: 'stop' },
                { ...param('addr', 14, 'rw'), connectionRole: 'modbus.slaveId' },
                { ...param('baud', 15, 'rw'), connectionRole: 'modbus.rtu.baudRate' },
            ],
        },
    })
    assert.ok(parsed.ok, JSON.stringify(!parsed.ok && parsed.issues))
    const profile = parsed.profile

    const env = EnvironmentSchema.parse({
        id: '11111111-1111-4111-8111-111111111113', kind: 'modbus-tcp',
        link: { type: 'ip', interfaceName: 'lo', network: '127.0.0.1/32' }, protocol: {},
    })
    const device = { id: '22222222-2222-4222-8222-222222222223', enabled: true, profileRef: 'acme.fault@1.0.0', name: 'D',
        address: { host: '127.0.0.1', port: 502, unitId: 1 }, values: {}, favorites: [] } as unknown as AttachedDevice
    const events: RuntimeEvent[] = []
    const rt = new EnvironmentRuntime(
        env,
        [device],
        { emit: (e) => events.push(e), onConfigValueChanged() {}, project: () => ({ projectId: 'check', projectName: 'check' }) },
        () => profile
    )

    let state = 3
    const reads: string[][] = []
    rt.driver = {
        async readMany(_t: unknown, ps: Array<{ key: string }>) {
            reads.push(ps.map((p) => p.key))
            return new Map<string, ReadOutcome>(ps.map((p) => [p.key, { ok: true, value: p.key === 'state' ? state : 7 }]))
        },
        async writeMany(_t: unknown, items: Array<{ parameter: { key: string } }>, options: RequestOptions) {
            const out = new Map<string, WriteOutcome>()
            for (const item of items) {
                out.set(item.parameter.key, item.parameter.key === 'c' ? { ok: false, error: new Error('нет') } : { ok: true })
                options.onWritten?.()
            }
            return out
        },
        getDiagnostics: () => null,
        resetDiagnostics() {},
        diagnosticsVersion: 0,
        getStatus: () => ({ state: 'connected' }),
    } as unknown as ProtocolDriver
    rt.enabled = true
    const dev = (rt as unknown as { devices: Map<string, DeviceRuntime> }).devices.get(device.id)!
    const signal = new AbortController().signal

    // Защита записи: «только в останове» при неизвестном состоянии — только с force; адрес — последним, после настроек линии
    assert.equal(prepareWrites(dev, { motor: 1 }, false).errors.motor?.params?.state, 'unknown')
    assert.equal(prepareWrites(dev, { motor: 1 }, true).items.length, 1)
    const order = prepareWrites(dev, { addr: 5, baud: 2, a: 1 }, false).items.map((i) => i.parameter.key)
    assert.deepEqual(order, ['a', 'baud', 'addr'])

    // Первый опрос — только статус (связь неизвестна); ответ есть — на связи, аварии нет
    await dev.pollStatus(signal)
    assert.deepEqual(reads.at(-1), ['state'])
    assert.equal(dev.getState().fault, false)
    assert.deepEqual(prepareWrites(dev, { motor: 1 }, false).errors, {}, 'привод стоит — можно')

    // Привод работает — нельзя даже с force
    state = 1
    await dev.pollStatus(signal)
    assert.equal(dev.getState().run, 'running')
    assert.equal(prepareWrites(dev, { motor: 1 }, true).errors.motor?.params?.state, 'running')
    state = 3
    await dev.pollStatus(signal)

    // Слово состояния = 4 — авария; со следующего опроса читается и код аварии
    state = 4
    await dev.pollStatus(signal)
    assert.equal(dev.getState().fault, true)
    assert.equal(dev.getState().run, 'stopped')
    await dev.pollStatus(signal)
    assert.deepEqual(reads.at(-1), ['state', 'err'])

    // Авария снята — код больше не читается
    state = 3
    await dev.pollStatus(signal)
    assert.equal(dev.getState().fault, false)
    await dev.pollStatus(signal)
    assert.deepEqual(reads.at(-1), ['state'])

    // Запись пачкой: сначала прогресс 0 из 3, после — прогресса нет; итог — 2 записано, 1 ошибка
    events.length = 0
    const items = ['a', 'b', 'c'].map((key) => ({ parameter: dev.getParameter(key)!, value: 1 }))
    await dev.write(items, { priority: 'user' })
    const states = events.flatMap((e) => (e.type === 'device' ? [e.state] : []))
    assert.deepEqual(states[0]?.writing, { done: 0, total: 3 })
    assert.equal(dev.getState().writing, null)
    dev.markWritten({ a: { ok: true }, b: { ok: true }, c: { ok: false } })
    assert.deepEqual({ ...dev.getState().lastWrite, at: undefined }, { ok: 2, failed: 1, at: undefined })

    console.log('fault: ok')
}

void main()
