// Самопроверка сервера BACnet/IP стенда его же клиентом: устройство-таблица напрямую (Who-Is, object-list, чтение,
// запись с приоритетом и снятие, отказы, авария), затем два устройства за маршрутизатором стенда (route, Who-Is-Router),
// имитатор по профилю ACME опознаётся драйвером, «Работа» и «Авария» по профилю. npx tsx core/bench/__checks__/bacnet-server.check.ts
import assert from 'node:assert/strict'
import dgram from 'node:dgram'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BacnetIpEnvironmentSchema, BenchBacnetServerSessionSchema, BenchBacnetSessionSchema, ProfileSchema, type BenchBacnetServerSession } from '@core/models'
import { getProfileFilePath } from '@core/config/paths'
import { BenchBacnetClient } from '@core/bench/BenchBacnetClient'
import { BenchBacnetServer } from '@core/bench/BenchBacnetServer'
import { UdpLink } from '@core/links'
import { BacnetDriver } from '@core/protocols/bacnet/driver'

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-bench-bacnet-server-'))

const PORT = 47881
const TABLE = '33333333-3333-4333-8333-333333333333'
const ACME = '44444444-4444-4444-8444-444444444444'
const P = (n: number) => `00000000-0000-4000-8000-00000000000${n}`

async function until(what: string, ok: () => boolean, ms = 3000): Promise<void> {
    const started = Date.now()
    while (!ok()) {
        if (Date.now() - started > ms) throw new Error(`Не дождались: ${what}`)
        await new Promise((r) => setTimeout(r, 20))
    }
}

/** Сырой кадр серверу и его ответ (hex). */
async function exchange(frame: number[]): Promise<string> {
    const sock = dgram.createSocket('udp4')
    await new Promise<void>((r) => sock.bind(0, '127.0.0.1', r))
    const reply = new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('сервер не ответил')), 1000)
        sock.once('message', (msg) => {
            clearTimeout(timer)
            resolve(msg.toString('hex'))
        })
    })
    sock.send(Buffer.from(frame), PORT, '127.0.0.1')
    try {
        return await reply
    } finally {
        sock.close()
    }
}

async function main() {
    const file = getProfileFilePath('acme.bx-200', '1.0.0')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.copyFileSync(path.resolve('examples/profiles/acme.bx-200@1.0.0.json'), file)
    const profile = ProfileSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))

    const tableDevice = {
        id: TABLE,
        instance: 100,
        name: 'AHU sim',
        objects: [
            { objectType: 2, instance: 1, name: 'Temp' },
            { objectType: 5, instance: 2, name: 'Fan' },
            { objectType: 19, instance: 3, name: 'Mode' },
            { objectType: 0, instance: 4, name: 'Sensor' },
        ],
    }
    let config: BenchBacnetServerSession = BenchBacnetServerSessionSchema.parse({
        id: '55555555-5555-4555-8555-555555555555',
        role: 'bacnet-server',
        link: { kind: 'bacnet-ip', port: PORT },
        devices: [tableDevice],
    })
    const server = new BenchBacnetServer(config, () => undefined)
    await server.connect()
    assert.equal(server.state().status, 'connected')

    // Порт только у одного сервера; другие сокеты процесса к нему не привязываются (Windows пустил бы с SO_REUSEADDR)
    const second = new BenchBacnetServer(config, () => undefined)
    await assert.rejects(second.connect(), /занят/)
    await assert.rejects(new UdpLink({ localPort: PORT }).open(), /занят сервером BACnet стенда/)

    let session = BenchBacnetSessionSchema.parse({
        id: '66666666-6666-4666-8666-666666666666',
        role: 'bacnet-client',
        link: { kind: 'bacnet-ip', ip: { type: 'ip', interfaceName: 'lo', network: '127.0.0.1/32' }, port: PORT },
        timeoutMs: 300,
        retries: 0,
        intervalMs: 200,
        writePriority: 8,
    })
    const client = new BenchBacnetClient(session, () => undefined)
    await client.connect()

    // Одно устройство — напрямую, без route
    assert.equal(await client.discover(), 1)
    const [dev] = client.state().discovered!
    assert.deepEqual(dev, { address: { host: '127.0.0.1', deviceInstance: 100 }, vendorId: 0, name: 'AHU sim', vendor: 'FieldForge', model: 'Comms bench' })
    const browsed = await client.browse(dev.address)
    assert.equal(browsed.total, 5)
    assert.deepEqual(
        browsed.objects.map((o) => `${o.objectType}:${o.instance}:${o.name}`),
        ['2:1:Temp', '5:2:Fan', '19:3:Mode', '0:4:Sensor']
    )

    session = {
        ...session,
        points: [
            { id: P(1), device: dev.address, objectType: 2, instance: 1, name: 'Temp', enabled: true },
            { id: P(2), device: dev.address, objectType: 5, instance: 2, name: 'Fan', enabled: true },
            { id: P(3), device: dev.address, objectType: 19, instance: 3, name: 'Mode', enabled: true },
            { id: P(4), device: dev.address, objectType: 0, instance: 4, name: 'Sensor', enabled: true },
        ],
    }
    await client.apply(session)
    const st = (n: number) => client.state().points![P(n)]
    await until('первый опрос', () => [1, 2, 3, 4].every((n) => st(n)?.at != null))
    assert.deepEqual([st(1).value, st(1).type, st(1).flags, st(1).units], [0, 'real', 0, 95])
    assert.deepEqual([st(2).value, st(2).type], [0, 'enumerated'])
    assert.deepEqual([st(3).value, st(3).type], [1, 'unsigned'])

    // Значение входа задаёт окно сервера
    await server.setObject(TABLE, 0, 4, 21.5)
    await until('датчик 21.5', () => st(4).value === 21.5)
    await assert.rejects(server.setObject(TABLE, 19, 3, 17), /от 1 до 16/)

    // Запись с приоритетом 8 поверх relinquishDefault; снятие — снова relinquishDefault
    await client.writePoint(P(1), 30)
    await until('AV1 = 30', () => st(1).value === 30)
    const av1 = () => server.state().bacnetDevices![TABLE].objects.find((o) => o.objectType === 2)!
    assert.deepEqual([av1().value, av1().priority], [30, 8])
    await server.setObject(TABLE, 2, 1, 5)
    assert.equal(av1().value, 30, 'запись клиента по приоритету важнее relinquishDefault')
    await client.writePoint(P(1), null)
    await until('AV1 после снятия = 5', () => st(1).value === 5)
    assert.equal(av1().priority, null)
    await client.writePoint(P(2), 1)
    await until('BV2 = 1', () => st(2).value === 1)
    await assert.rejects(client.writePoint(P(4), 1), /write-access-denied/)
    await assert.rejects(client.writePoint(P(3), 20), /value-out-of-range/)

    // Авария устройства — fault во флагах всех объектов
    config = { ...config, devices: [{ ...config.devices[0], fault: true }] }
    await server.apply(config)
    await until('fault во флагах', () => st(1).flags === 2 && st(3).flags === 2)
    assert.equal(st(1).value, 5, 'пересборка не сбрасывает значения')

    // Неподдерживаемая служба (ReadPropertyMultiple) — Reject unrecognized-service
    assert.equal(await exchange([0x81, 0x0a, 0x00, 0x0c, 0x01, 0x04, 0x00, 0x05, 0x07, 0x0e, 0x0c, 0x00]), '810a00090100600709')

    // Два устройства — из сети 1000 за маршрутизатором стенда
    config = BenchBacnetServerSessionSchema.parse({
        ...config,
        devices: [{ ...tableDevice, fault: false }, { id: ACME, instance: 200, name: 'Drive 1', profile: 'acme.bx-200@1.0.0' }],
    })
    await server.apply(config)
    assert.equal(await exchange([0x81, 0x0a, 0x00, 0x07, 0x01, 0x80, 0x00]), '810a000901800103e8')
    assert.equal(await client.discover(), 2)
    const [table, drive] = client.state().discovered!
    assert.deepEqual(table.address, { host: '127.0.0.1', deviceInstance: 100, route: { network: 1000, mac: '000064' } })
    assert.deepEqual([drive.address.route, drive.vendorId, drive.name, drive.vendor, drive.model], [{ network: 1000, mac: '0000C8' }, 999, 'Drive 1', 'ACME Drives', 'BX-200'])

    // Имитатор по профилю опознаётся по объекту device
    const driver = new BacnetDriver(
        BacnetIpEnvironmentSchema.parse({
            id: '77777777-7777-4777-8777-777777777777',
            kind: 'bacnet-ip',
            link: { type: 'ip', interfaceName: 'lo', network: '127.0.0.1/32' },
            protocol: { localPort: PORT + 1, port: PORT, timeout: 300, retries: 0 },
        })
    )
    await driver.start()
    const identified = await driver.identify(drive.address, [profile], { priority: 'user' })
    assert.equal(identified.method, 'identity')
    assert.deepEqual(identified.candidates, ['acme.bx-200@1.0.0'])
    await driver.dispose()

    // Объекты профиля через маршрутизатор: отпечаток AV4 = 50, «Работа» и «Авария» — BI1/BI2 по описанию статуса
    session = { ...session, points: [{ id: P(5), device: drive.address, objectType: 2, instance: 4, name: 'max_frequency', enabled: true }] }
    await client.apply(session)
    await until('AV4 за маршрутизатором', () => st(5)?.value === 50)
    const bi = (n: number) => server.state().bacnetDevices![ACME].objects.find((o) => o.objectType === 3 && o.instance === n)!.value
    config = { ...config, devices: [config.devices[0], { ...config.devices[1], running: true }] }
    await server.apply(config)
    assert.deepEqual([bi(1), bi(2)], [1, 0])
    config = { ...config, devices: [config.devices[0], { ...config.devices[1], running: true, fault: true }] }
    await server.apply(config)
    assert.deepEqual([bi(1), bi(2)], [0, 1], 'авария останавливает работу')

    // Профиль пропал из каталога — устройство в состоянии без модели и объектов, не отвечает
    config = { ...config, devices: [config.devices[0], { ...config.devices[1], profile: 'acme.gone@1.0.0' }] }
    await server.apply(config)
    assert.deepEqual(server.state().bacnetDevices![ACME], { model: null, hasStatus: false, objects: [] })
    assert.ok(server.trafficSince(0).some((l) => l.dir === 'err' && l.text.includes('acme.gone@1.0.0')))

    assert.ok(server.trafficSince(0).some((l) => l.dir === 'info' && l.text === '#100 AV 1: ← 30 (приоритет 8)'))
    await client.disconnect()
    await server.disconnect()
    assert.equal(server.state().status, 'stopped')
    // Остановленный сервер порт отпускает
    const after = new UdpLink({ localPort: PORT })
    await after.open()
    await after.close()
    console.log('bench bacnet server: ok')
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
