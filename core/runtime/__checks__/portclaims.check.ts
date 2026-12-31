// Самопроверка COM-порта на несколько открытых проектов: npx tsx core/runtime/__checks__/portclaims.check.ts
import assert from 'node:assert/strict'
import { EnvironmentSchema } from '@core/models'
import type { ProtocolDriver } from '@core/protocols'
import { EnvironmentRuntime } from '@core/runtime/EnvironmentRuntime'
import { PortClaims, portClaims } from '@core/runtime/portClaims'

const tick = () => new Promise((r) => setTimeout(r, 0))

/** Линия проекта name на COM1 с драйвером-заглушкой: started — открыт ли порт. */
function line(name: string) {
    const env = EnvironmentSchema.parse({
        id: '11111111-1111-4111-8111-111111111111',
        kind: 'modbus-rtu',
        link: { type: 'serial', port: 'COM1', baudRate: 19200, dataBits: 8, parity: 'none', stopBits: 1 },
        protocol: {},
    })
    const rt = new EnvironmentRuntime(env, [], { emit() {}, onConfigValueChanged() {}, project: () => ({ projectId: name, projectName: name }) }, () => null)
    const state = { started: false }
    rt.driver = {
        async start() {
            assert.equal(portOpen.by, null, `${name}: порт уже открыт линией ${portOpen.by}`)
            portOpen.by = name
            state.started = true
        },
        async stop() {
            if (state.started) portOpen.by = null
            state.started = false
        },
        async dispose() {
            if (state.started) portOpen.by = null
            state.started = false
        },
        getDiagnostics: () => null,
        resetDiagnostics() {},
        diagnosticsVersion: 0,
        getStatus: () => ({ state: state.started ? 'connected' : 'disconnected' }),
        onStatusChange: () => () => {},
    } as unknown as ProtocolDriver
    return rt
}
const portOpen: { by: string | null } = { by: null }

async function main() {
    // Реестр сам по себе: резерв на время takeOver не даёт третьему перехватить порт
    const claims = new PortClaims()
    const A = { projectId: 'A', projectName: 'A', environmentId: 'e' }
    const B = { projectId: 'B', projectName: 'B', environmentId: 'e' }
    const C = { projectId: 'C', projectName: 'C', environmentId: 'e' }
    let cGot: unknown = 'none'
    claims.onRelease(() => {
        cGot = claims.claim('serial:COM9', C, async () => {})
    })
    assert.equal(claims.claim('serial:COM9', A, async () => claims.release('serial:COM9', A)), null)
    assert.equal(claims.claim('serial:COM9', B, async () => {})?.projectId, 'A')
    claims.release('serial:COM9', B) // не владелец — ничего
    assert.equal(claims.holder('serial:COM9')?.projectId, 'A')
    await claims.takeOver('serial:COM9', B)
    assert.equal((cGot as { projectId: string } | null)?.projectId, 'B', 'C на освобождении видит резерв за B')
    assert.equal(claims.claim('serial:COM9', B, async () => {}), null)

    // Линии двух проектов на одном COM1
    const p1 = line('P1')
    const p2 = line('P2')
    await p1.connect()
    assert.equal(p1.connected, true)
    await p2.connect()
    assert.equal(p2.connected, false)
    assert.equal(p2.getConnection().busy?.projectId, 'P1')
    assert.throws(() => p2.requireConnected(), /занят проектом «P1»/)

    // P1 отключился — ждущая P2 подключается сама
    await p1.disconnect()
    await tick()
    assert.equal(p2.connected, true)
    assert.equal(portOpen.by, 'P2')

    // Забрать порт: P2 отключается и помнит, кто забрал; P3, ждавшая порт, его не перехватывает
    const p3 = line('P3')
    await p3.connect()
    assert.equal(p3.getConnection().busy?.projectId, 'P2')
    await p1.connect({ takeover: true })
    await tick()
    assert.equal(p1.connected, true)
    assert.equal(portOpen.by, 'P1')
    assert.equal(p2.enabled, false)
    assert.equal(p2.getConnection().takenBy?.projectId, 'P1')
    assert.equal(p3.getConnection().busy?.projectId, 'P1')

    // «Отключить» у линии, у которой забрали порт, убирает отметку
    await p2.disconnect()
    assert.equal(p2.getConnection().takenBy, null)

    // Закрытие проекта (dispose) освобождает порт — P3 подключается
    await p1.dispose()
    await tick()
    assert.equal(p3.connected, true)
    assert.equal(portOpen.by, 'P3')
    assert.equal(portClaims.holder('serial:COM1')?.projectId, 'P3')

    await p3.disconnect()
    await p2.dispose()
    await p3.dispose()
    assert.equal(portClaims.holder('serial:COM1'), null)
    console.log('portclaims: ok')
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
