// Самопроверка клиента BACnet/IP стенда на имитаторе устройства (loopback): Who-Is и устройство за маршрутизатором,
// object-list по элементам, опрос presentValue/statusFlags/units, запись с приоритетом, снятие (NULL), ошибки и молчащее
// устройство (его точки в круге ждут один таймаут). npx tsx core/bench/__checks__/bacnet.check.ts
import assert from 'node:assert/strict'
import dgram from 'node:dgram'
import { BenchBacnetSessionSchema, type BenchBacnetPoint, type BenchBacnetSession } from '@core/models'
import { BenchBacnetClient, writeValueOf } from '@core/bench/BenchBacnetClient'
import { encodeWriteProperty } from '@core/protocols/bacnet/encoding'

const PORT = 47871
const DIRECT = 2001
const ROUTED = 5001
const NET = 7
const MAC = 0x05

type Value = { real: number } | { unsigned: number } | { enumerated: number } | { text: string } | { bits: number }
const objectId = (type: number, instance: number) => type * 0x400000 + instance
const u32 = (v: number) => [v >>> 24, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff]

/** Объекты двух устройств: напрямую и за маршрутизатором (сеть 7, MAC 05). */
const devices: Record<'direct' | 'routed', Map<string, Value>> = {
    direct: new Map<string, Value>([
        ['8:2001:77', { text: 'AHU-1 controller' }],
        ['8:2001:121', { text: 'ACME' }],
        ['8:2001:70', { text: 'X1' }],
        ['2:1:77', { text: 'Supply temp' }],
        ['2:1:85', { real: 21.5 }],
        ['2:1:111', { bits: 0x20 }], // overridden
        ['2:1:117', { enumerated: 62 }], // °C
        ['4:2:77', { text: 'Fan cmd' }],
        ['4:2:85', { enumerated: 1 }],
        ['4:2:111', { bits: 0 }],
        ['19:3:77', { text: 'Mode' }],
        ['19:3:85', { unsigned: 2 }],
        ['19:3:111', { bits: 0 }],
    ]),
    routed: new Map<string, Value>([
        ['8:5001:77', { text: 'VAV-5' }],
        ['0:1:77', { text: 'Damper' }],
        ['0:1:85', { real: 7.25 }],
        ['0:1:111', { bits: 0 }],
        ['0:1:117', { enumerated: 98 }],
    ]),
}
const objectList: Record<'direct' | 'routed', number[]> = {
    direct: [objectId(8, DIRECT), objectId(2, 1), objectId(4, 2), objectId(19, 3)],
    routed: [objectId(8, ROUTED), objectId(0, 1)],
}
const writes: Array<{ key: string; value: string; priority: number | null }> = []

function encodeValue(v: Value): number[] {
    if ('real' in v) {
        const b = Buffer.alloc(4)
        b.writeFloatBE(v.real)
        return [0x44, ...b]
    }
    if ('unsigned' in v) return [0x21, v.unsigned]
    if ('enumerated' in v) return [0x91, v.enumerated]
    if ('bits' in v) return [0x82, 0x04, v.bits]
    const text = Buffer.from(v.text, 'utf8')
    return [0x75, text.length + 1, 0x00, ...text]
}

/** BVLC + NPDU (за маршрутизатором — с SNET/SADR) + APDU. */
function frame(apdu: number[], routed: boolean): Buffer {
    const body = [...(routed ? [0x01, 0x08, 0, NET, 1, MAC] : [0x01, 0x00]), ...apdu]
    return Buffer.from([0x81, 0x0a, 0, body.length + 4, ...body])
}

const iAm = (instance: number, vendor: number) => [0x10, 0x00, 0xc4, ...u32(objectId(8, instance)), 0x22, 0x05, 0xc4, 0x91, 0x03, 0x21, vendor]

const sim = dgram.createSocket({ type: 'udp4', reuseAddr: true })
sim.on('message', (msg, rinfo) => {
    const send = (apdu: number[], routed: boolean) => sim.send(frame(apdu, routed), rinfo.port, rinfo.address)
    // NPDU: DNET/DADR — запрос к устройству за маршрутизатором
    let p = 4
    const control = msg[p + 1]
    p += 2
    let routed = false
    let global = false
    if (control & 0x20) {
        global = msg.readUInt16BE(p) === 0xffff
        if (!global) {
            assert.equal(msg.readUInt16BE(p), NET)
            assert.deepEqual([...msg.subarray(p + 3, p + 3 + msg[p + 2])], [MAC])
            routed = true
        }
        p += 3 + msg[p + 2] + 1 // + hop count
    }
    const type = msg[p] >> 4
    if (type === 1 && msg[p + 1] === 8) {
        // Глобальная рассылка — иначе маршрутизатор не передал бы её устройству за собой
        assert.ok(global, 'Who-Is с DNET 0xFFFF')
        // Who-Is: ответ прямого устройства и устройства за маршрутизатором
        send(iAm(DIRECT, 0xe7), false)
        send(iAm(ROUTED, 5), true)
        return
    }
    if (type !== 0) return
    const invokeId = msg[p + 2]
    const service = msg[p + 3]
    p += 4
    assert.equal(msg[p], 0x0c)
    const oid = msg.readUInt32BE(p + 1)
    const objectBytes = [...msg.subarray(p + 1, p + 5)]
    p += 5
    const propLen = msg[p] & 0x07
    const property = msg.readUIntBE(p + 1, propLen)
    p += 1 + propLen
    let index: number | null = null
    if (msg[p] === 0x29) {
        index = msg[p + 1]
        p += 2
    }
    const dev = routed ? 'routed' : 'direct'
    const objects = devices[dev]
    const key = `${Math.floor(oid / 0x400000)}:${oid % 0x400000}:${property}`
    const error = (code: number) => send([0x50, invokeId, service, 0x91, code === 31 ? 1 : 2, 0x91, code], routed)
    const ack = (value: number[]) =>
        send([0x30, invokeId, 12, 0x0c, ...objectBytes, 0x19, property, ...(index === null ? [] : [0x29, index]), 0x3e, ...value, 0x3f], routed)

    if (service === 12) {
        if (property === 76) {
            const list = objectList[dev]
            if (index === null || index > list.length) return error(42)
            return ack(index === 0 ? [0x21, list.length] : [0xc4, ...u32(list[index - 1])])
        }
        const value = objects.get(key)
        if (value) return ack(encodeValue(value))
        const known = [...objects.keys()].some((k) => k.startsWith(key.slice(0, key.lastIndexOf(':') + 1)))
        return error(known ? 32 : 31)
    }
    if (service === 15) {
        assert.equal(msg[p], 0x3e)
        const tag = msg[p + 1]
        const length = tag >> 4 <= 1 ? 0 : tag & 0x07
        const bytes = msg.subarray(p + 1, p + 2 + length)
        p += 2 + length
        assert.equal(msg[p], 0x3f)
        const priority = msg[p + 1] === 0x49 ? msg[p + 2] : null
        writes.push({ key, value: bytes.toString('hex'), priority })
        if (tag === 0x00) objects.set(key, { real: 20 }) // NULL: relinquish-default
        else if (tag === 0x44) objects.set(key, { real: bytes.readFloatBE(1) })
        else if (tag >> 4 === 9) objects.set(key, { enumerated: bytes[1] })
        else objects.set(key, { unsigned: bytes[1] })
        send([0x20, invokeId, 15], routed)
    }
})

async function until(what: string, ok: () => boolean, ms = 3000): Promise<void> {
    const started = Date.now()
    while (!ok()) {
        if (Date.now() - started > ms) throw new Error(`Не дождались: ${what}`)
        await new Promise((r) => setTimeout(r, 20))
    }
}

const point = (id: string, device: BenchBacnetPoint['device'], objectType: number, instance: number): BenchBacnetPoint => ({
    id,
    device,
    objectType,
    instance,
    name: '',
    enabled: true,
})

async function main() {
    // Кодирование записи: NULL и целое со знаком — минимальной длины
    assert.ok(Buffer.from(encodeWriteProperty(1, 2, 1, 85, { kind: 'null' }, 8, undefined)).toString('hex').endsWith('3e003f4908'))
    assert.ok(Buffer.from(encodeWriteProperty(1, 45, 1, 85, { kind: 'signed', value: -129 }, null, undefined)).toString('hex').endsWith('3e32ff7f3f'))
    assert.ok(Buffer.from(encodeWriteProperty(1, 5, 1, 85, { kind: 'boolean', value: true }, null, undefined)).toString('hex').endsWith('3e113f'))
    // Тип записи: по прочитанному, иначе по классу объекта
    assert.deepEqual(writeValueOf(2, null, 1.5), { kind: 'real', value: 1.5 })
    assert.deepEqual(writeValueOf(2, 'unsigned', 3), { kind: 'unsigned', value: 3 })
    assert.deepEqual(writeValueOf(4, null, 1), { kind: 'enumerated', value: 1 })
    assert.throws(() => writeValueOf(19, null, 2.5), /целое/)
    assert.throws(() => writeValueOf(40, 'string', 1), /Строковые/)
    assert.throws(() => writeValueOf(17, null, 1), /неизвестен/)

    await new Promise<void>((r) => sim.bind(PORT, '127.0.0.1', r))
    let session: BenchBacnetSession = BenchBacnetSessionSchema.parse({
        id: '22222222-2222-4222-8222-222222222222',
        role: 'bacnet-client',
        link: { kind: 'bacnet-ip', ip: { type: 'ip', interfaceName: 'lo', network: '127.0.0.1/32' }, port: PORT },
        timeoutMs: 300,
        retries: 0,
        intervalMs: 200,
        writePriority: 8,
    })
    const client = new BenchBacnetClient(session, () => undefined)
    await client.connect()
    assert.equal(client.state().status, 'connected')

    // Поиск: оба устройства, у устройства за маршрутизатором — route; свойства device прочитаны через него
    assert.equal(await client.discover(), 2)
    const [direct, routed] = client.state().discovered!
    assert.deepEqual(direct, { address: { host: '127.0.0.1', deviceInstance: DIRECT }, vendorId: 0xe7, name: 'AHU-1 controller', vendor: 'ACME', model: 'X1' })
    assert.deepEqual(routed.address, { host: '127.0.0.1', deviceInstance: ROUTED, route: { network: NET, mac: '05' } })
    assert.equal(routed.name, 'VAV-5')
    assert.equal(routed.vendor, null, 'нет свойства — null, не ошибка')

    // Объекты: object-list по элементам, без самого device, с objectName
    const browsed = await client.browse(direct.address)
    assert.equal(browsed.total, 4)
    assert.deepEqual(browsed.objects, [
        { objectType: 2, instance: 1, name: 'Supply temp' },
        { objectType: 4, instance: 2, name: 'Fan cmd' },
        { objectType: 19, instance: 3, name: 'Mode' },
    ])

    // Опрос: значения, флаги, единицы; неизвестный объект — ошибка только своей точки; молчащее устройство — один таймаут за круг
    const mute = { host: '127.0.0.9', deviceInstance: 3000 }
    session = {
        ...session,
        points: [
            point('00000000-0000-4000-8000-000000000001', direct.address, 2, 1),
            point('00000000-0000-4000-8000-000000000002', direct.address, 4, 2),
            point('00000000-0000-4000-8000-000000000003', direct.address, 19, 3),
            point('00000000-0000-4000-8000-000000000004', routed.address, 0, 1),
            point('00000000-0000-4000-8000-000000000005', direct.address, 2, 99),
            point('00000000-0000-4000-8000-000000000006', mute, 2, 1),
            point('00000000-0000-4000-8000-000000000007', mute, 2, 2),
        ],
    }
    await client.apply(session)
    const st = (n: number) => client.state().points![`00000000-0000-4000-8000-00000000000${n}`]
    await until('опрос всех точек', () => [1, 2, 3, 4, 5, 6, 7].every((n) => st(n)?.at != null))
    assert.deepEqual([st(1).value, st(1).type, st(1).flags, st(1).units], [21.5, 'real', 4, 62])
    assert.deepEqual([st(2).value, st(2).type, st(2).flags, st(2).units], [1, 'enumerated', 0, null])
    assert.deepEqual([st(3).value, st(3).type], [2, 'unsigned'])
    assert.deepEqual([st(4).value, st(4).units], [7.25, 98])
    assert.match(st(5).error!.message, /unknown-object/)
    assert.equal(st(6).error?.code, 'device-timeout')
    assert.equal(st(7).error?.code, 'device-timeout')
    assert.equal(st(7).tx, 0, 'вторая точка молчащего устройства в том же круге не запрашивается')

    // Запись с приоритетом подключения, снятие, binary — ENUMERATED; запись сразу перечитывается
    await client.writePoint('00000000-0000-4000-8000-000000000001', 30)
    await until('перечитано 30', () => st(1).value === 30)
    await client.writePoint('00000000-0000-4000-8000-000000000001', null)
    await until('после снятия — relinquish-default', () => st(1).value === 20)
    await client.writePoint('00000000-0000-4000-8000-000000000002', 0)
    await client.writePoint('00000000-0000-4000-8000-000000000004', 12.5) // AI за маршрутизатором: без приоритета
    assert.deepEqual(writes, [
        { key: '2:1:85', value: '4441f00000', priority: 8 },
        { key: '2:1:85', value: '00', priority: 8 },
        { key: '4:2:85', value: '9100', priority: 8 },
        { key: '0:1:85', value: '4441480000', priority: null },
    ])
    await assert.rejects(client.writePoint('00000000-0000-4000-8000-000000000004', null), /командуемого/)
    await assert.rejects(client.writePoint('00000000-0000-4000-8000-000000000003', 1.5), /целое/)

    // Журнал: датаграммы с адресом, ошибки точек
    const lines = client.trafficSince(0)
    assert.ok(lines.some((l) => l.dir === 'tx' && l.text.startsWith(`127.0.0.1:${PORT}  81 0B`)), 'Who-Is широковещательно')
    assert.ok(lines.some((l) => l.dir === 'rx' && l.text.startsWith(`127.0.0.1:${PORT}  81 0A`)))
    assert.ok(lines.some((l) => l.dir === 'err' && l.text.includes('AV 99')))

    await client.disconnect()
    assert.equal(client.state().status, 'stopped')
    await assert.rejects(client.discover(), /не включено/)
    sim.close()
    console.log('bench bacnet: ok')
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
