// Самопроверка клиента стенда на своём Modbus TCP-сервере: опрос 01/03, запись 05/06/16, журнал кадров,
// исключение, смена диапазона, сброс; COM-порт проекта — port-busy, «Забрать порт» и обратно. npx tsx core/bench/__checks__/client.check.ts
import assert from 'node:assert/strict'
import net from 'node:net'
import { BenchClientSessionSchema, getLinkResource, type SerialLinkConfig } from '@core/models'
import { BenchClient } from '@core/bench/BenchClient'
import { portClaims } from '@core/runtime/portClaims'

const regs = Array.from({ length: 100 }, (_, i) => i * 10)
const coils = Array.from({ length: 100 }, (_, i) => (i % 3 === 0 ? 1 : 0))
const seen: number[] = []

/** Ответ на PDU устройства с адресом 1: 100 регистров хранения и 100 катушек. */
function reply(pdu: Buffer): Buffer {
    const fc = pdu[0]
    seen.push(fc)
    const a = pdu.readUInt16BE(1)
    const n = pdu.readUInt16BE(3)
    const exception = (code: number) => Buffer.from([fc | 0x80, code])
    switch (fc) {
        case 1: {
            if (a + n > coils.length) return exception(2)
            const bytes = Buffer.alloc(Math.ceil(n / 8))
            for (let i = 0; i < n; i++) if (coils[a + i]) bytes[i >> 3] |= 1 << (i & 7)
            return Buffer.concat([Buffer.from([1, bytes.length]), bytes])
        }
        case 3: {
            if (a + n > regs.length) return exception(2)
            const out = Buffer.alloc(2 + n * 2)
            out[0] = 3
            out[1] = n * 2
            for (let i = 0; i < n; i++) out.writeUInt16BE(regs[a + i], 2 + i * 2)
            return out
        }
        case 5:
            coils[a] = n === 0xff00 ? 1 : 0
            return pdu.subarray(0, 5)
        case 6:
            regs[a] = n
            return pdu.subarray(0, 5)
        case 16:
            for (let i = 0; i < n; i++) regs[a + i] = pdu.readUInt16BE(6 + i * 2)
            return pdu.subarray(0, 5)
        default:
            return exception(1)
    }
}

const server = net.createServer((socket) => {
    let buf = Buffer.alloc(0)
    socket.on('error', () => undefined)
    socket.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk])
        while (buf.length >= 7 && buf.length >= 6 + buf.readUInt16BE(4)) {
            const frame = buf.subarray(0, 6 + buf.readUInt16BE(4))
            buf = buf.subarray(frame.length)
            if (frame[6] !== 1) continue // чужой адрес — молчим
            const pdu = reply(frame.subarray(7))
            const head = Buffer.alloc(7)
            frame.copy(head, 0, 0, 4)
            head.writeUInt16BE(pdu.length + 1, 4)
            head[6] = 1
            socket.write(Buffer.concat([head, pdu]))
        }
    })
})

async function until(what: string, ok: () => boolean, ms = 3000): Promise<void> {
    const end = Date.now() + ms
    while (!ok()) {
        if (Date.now() > end) throw new Error(`не дождались: ${what}`)
        await new Promise((r) => setTimeout(r, 20))
    }
}

const P1 = '00000000-0000-4000-8000-000000000001'
const P2 = '00000000-0000-4000-8000-000000000002'
const P3 = '00000000-0000-4000-8000-000000000003'

async function main() {
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const { port } = server.address() as net.AddressInfo

    const session = BenchClientSessionSchema.parse({
        id: '00000000-0000-4000-8000-0000000000a1',
        role: 'client',
        link: { kind: 'modbus-tcp', host: '127.0.0.1', port },
        timeoutMs: 300,
        polls: [
            { id: P1, unit: 1, area: 'holding', start: 0, count: 4, intervalMs: 100 },
            { id: P2, unit: 1, area: 'coil', start: 0, count: 8, intervalMs: 100 },
            { id: P3, unit: 1, area: 'holding', start: 98, count: 4, intervalMs: 100 },
        ],
    })
    const client = new BenchClient(session, () => undefined)
    const st = () => client.state()

    await client.connect(false)
    await until('чтение 03', () => st().polls[P1]?.values != null)
    assert.deepEqual(st().polls[P1].values, [0, 10, 20, 30])
    await until('чтение 01', () => st().polls[P2]?.values != null)
    assert.deepEqual(st().polls[P2].values, [1, 0, 0, 1, 0, 0, 1, 0])
    await until('исключение', () => st().polls[P3]?.error != null)
    assert.equal(st().polls[P3].error?.code, 'device-exception')
    assert.equal(st().polls[P3].values, null)
    assert.equal(st().status, 'connected')

    // Запись: один регистр — 06, с флагом — 16, два слова — 16, катушка — 05
    seen.length = 0
    await client.write({ unit: 1, area: 'holding', address: 2, values: [1234], multiple: false })
    assert.equal(regs[2], 1234)
    assert.ok(seen.includes(6))
    seen.length = 0
    await client.write({ unit: 1, area: 'holding', address: 3, values: [77], multiple: true })
    assert.equal(regs[3], 77)
    assert.ok(seen.includes(16) && !seen.includes(6), 'флаг «Запись функцией 16»')
    await client.write({ unit: 1, area: 'holding', address: 4, values: [0x4049, 0x0fdb], multiple: false })
    assert.deepEqual(regs.slice(4, 6), [0x4049, 0x0fdb])
    await client.write({ unit: 1, area: 'coil', address: 1, values: [1], multiple: false })
    assert.equal(coils[1], 1)
    await until('перечитано после записи', () => st().polls[P1]?.values?.[2] === 1234 && st().polls[P1]?.values?.[3] === 77)
    await assert.rejects(client.write({ unit: 1, area: 'input', address: 0, values: [1], multiple: false }), { code: 'bad-request' })
    await assert.rejects(client.write({ unit: 1, area: 'coil', address: 0, values: [1, 0], multiple: false }), { code: 'bad-request' })

    // Журнал: кадры целиком в hex и строка ошибки
    const lines = client.trafficSince(0)
    assert.ok(lines.some((l) => l.dir === 'tx' && / 00 00 00 06 01 06 00 02 04 D2$/.test(l.text)), 'TX 06 в журнале')
    assert.ok(lines.some((l) => l.dir === 'rx' && / 01 03 08 00 00 00 0A 00 14 00 1E$/.test(l.text)), 'RX 03 в журнале')
    assert.ok(lines.some((l) => l.dir === 'err'))
    assert.equal(client.trafficSince(lines.at(-1)!.id).length, 0)

    // Другой диапазон — прежние значения не показываются, новые из нового диапазона
    await client.apply({ ...session, polls: session.polls.map((p) => (p.id === P1 ? { ...p, start: 10 } : p)) })
    assert.equal(st().polls[P1], undefined)
    await until('новый диапазон', () => st().polls[P1]?.values != null)
    assert.deepEqual(st().polls[P1].values, [100, 110, 120, 130])

    client.reset()
    assert.equal(st().polls[P2].tx, 0)
    assert.equal(client.trafficSince(0).length, 0)

    await client.disconnect()
    assert.equal(st().status, 'stopped')
    await assert.rejects(client.write({ unit: 1, area: 'holding', address: 0, values: [1], multiple: false }), { code: 'not-connected' })

    // COM-порт держит проект: стенд получает port-busy с именем проекта, «Забрать порт» отключает линию проекта
    const serial: SerialLinkConfig = { type: 'serial', port: '/dev/ff-bench-check', baudRate: 9600, dataBits: 8, parity: 'none', stopBits: 1 }
    const resource = getLinkResource(serial)!
    const project = { projectId: 'p1', projectName: 'Котельная', environmentId: 'e1' }
    let yielded = 0
    assert.equal(
        portClaims.claim(resource, project, async () => {
            yielded++
            portClaims.release(resource, project)
        }),
        null
    )
    const rtu = new BenchClient(BenchClientSessionSchema.parse({ id: '00000000-0000-4000-8000-0000000000a2', role: 'client', link: { kind: 'modbus-rtu', serial } }), () => undefined)
    await assert.rejects(rtu.connect(false), (e: { code?: string; params?: { name?: string } }) => e.code === 'port-busy' && e.params?.name === 'Котельная')
    await rtu.connect(true)
    assert.equal(yielded, 1)
    assert.equal(portClaims.holder(resource)?.projectId, 'bench')
    // Проект забирает порт обратно — стенд отключён, причина видна
    await portClaims.takeOver(resource, project)
    assert.equal(rtu.state().status, 'stopped')
    assert.equal(rtu.state().takenBy, 'Котельная')
    assert.equal(portClaims.holder(resource), null)

    server.close()
    console.log('bench client: ok')
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
