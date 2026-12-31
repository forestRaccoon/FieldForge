// Самопроверка авто-обновления: опрашиваются только видимые ключи. npx tsx core/runtime/__checks__/watch.check.ts
import assert from 'node:assert/strict'
import { EnvironmentSchema, parseProfileDocument, type AttachedDevice } from '@core/models'
import type { ProtocolDriver, ReadOutcome } from '@core/protocols'
import { EnvironmentRuntime } from '@core/runtime/EnvironmentRuntime'

const L = (s: string) => ({ ru: s, en: s })
const u16 = { kind: 'int', size: 2, signed: false }
const param = (key: string, register: number, access = 'r') => ({
    key, group: 'g', name: L(key), address: { modbus: { area: 'holding', register } }, type: u16, access, valueType: 'numeric',
})

async function main() {
    const parsed = parseProfileDocument({
        schemaVersion: '2.0', id: '6f0c3f1a-1b2c-4d3e-8f40-5a6b7c8d9e02', code: 'acme.watch', version: '1.0.0', vendor: 'ACME', model: 'W',
        type: L('VFD'), protocols: ['modbus-tcp'], defaults: { modbus: { slaveId: 1 } },
        status: { source: 'state', mode: 'value', data: [1] },
        monitoring: { groups: [{ id: 'g', name: L('G') }], parameters: Array.from({ length: 50 }, (_, i) => param(`m${i}`, 100 + i)).concat([param('state', 1)]) },
        configuration: { groups: [{ id: 'g', name: L('G') }], parameters: [param('w', 300, 'w')] },
    })
    assert.ok(parsed.ok, JSON.stringify(!parsed.ok && parsed.issues))
    const profile = parsed.profile

    const env = EnvironmentSchema.parse({
        id: '11111111-1111-4111-8111-111111111112', kind: 'modbus-tcp',
        link: { type: 'ip', interfaceName: 'lo', network: '127.0.0.1/32' }, protocol: {},
    })
    const device = { id: '22222222-2222-4222-8222-222222222222', enabled: true, profileRef: 'acme.watch@1.0.0', name: 'D',
        address: { host: '127.0.0.1', port: 502, unitId: 1 }, values: {} } as unknown as AttachedDevice
    const rt = new EnvironmentRuntime(
        env,
        [device],
        { emit() {}, onConfigValueChanged() {}, project: () => ({ projectId: 'check', projectName: 'check' }) },
        () => profile
    )

    const reads: string[][] = []
    rt.driver = {
        async readMany(_t: unknown, ps: Array<{ key: string }>) {
            reads.push(ps.map((p) => p.key))
            return new Map<string, ReadOutcome>(ps.map((p) => [p.key, { ok: true, value: 1 }]))
        },
        getDiagnostics: () => null,
        resetDiagnostics() {},
        diagnosticsVersion: 0,
        getStatus: () => ({ state: 'connected' }),
    } as unknown as ProtocolDriver
    rt.enabled = true

    // На экране три параметра; неизвестный и только-для-записи ключи отбрасываются
    rt.setWatch({ deviceId: device.id, section: 'monitoring', keys: ['m3', 'm4', 'state', 'nope', 'w'] })
    reads.length = 0
    await (rt as unknown as { pollWatch(s: AbortSignal): Promise<void> }).pollWatch(new AbortController().signal)
    // Цикл авто-обновления тоже успевает выполнить первый проход — все чтения должны быть только по видимым ключам
    assert.ok(reads.length > 0 && reads.every((r) => JSON.stringify(r) === JSON.stringify(['m3', 'm4', 'state'])), JSON.stringify(reads))
    // Статус в видимых ключах — отдельный опрос статуса этому устройству не нужен
    assert.equal((rt as unknown as { isCoveredByWatch(d: unknown): boolean }).isCoveredByWatch(
        (rt as unknown as { devices: Map<string, unknown> }).devices.get(device.id)), true)

    // Прокрутка: сменились ключи — читаются новые
    rt.setWatch({ deviceId: device.id, section: 'monitoring', keys: ['m40', 'm41'] })
    reads.length = 0
    await (rt as unknown as { pollWatch(s: AbortSignal): Promise<void> }).pollWatch(new AbortController().signal)
    assert.ok(reads.length > 0 && reads.every((r) => JSON.stringify(r) === JSON.stringify(['m40', 'm41'])), JSON.stringify(reads))

    rt.setWatch(null)
    console.log('watch: ok')
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
