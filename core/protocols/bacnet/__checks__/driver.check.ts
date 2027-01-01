// Самопроверка BACnet/IP-драйвера против имитатора устройства на loopback:
// npx tsx core/protocols/bacnet/__checks__/driver.check.ts
import assert from 'node:assert/strict'
import dgram from 'node:dgram'
import { readFileSync } from 'node:fs'
import { EnvironmentSchema, ProfileSchema, type BacnetIpAddress } from '@core/models'
import { isDeviceExceptionError, isProtocolError } from '@core/protocols'
import { BacnetDriver } from '@core/protocols/bacnet/driver'

const DEVICE_PORT = 47851
const CLIENT_PORT = 47852
const INSTANCE = 2001
const MUTE_INSTANCE = 3000

// --- имитатор устройства -----------------------------------------------------

type SimValue = { real: number } | { unsigned: number } | { enumerated: number } | { text: string }
const objects = new Map<string, SimValue>([
    ['8:2001:120', { unsigned: 999 }], // vendorIdentifier
    ['8:2001:70', { text: 'BX-200' }], // modelName
    ['8:2001:121', { text: 'ACME Drives' }],
    ['8:2001:44', { text: '1.4.2' }],
    ['8:2001:77', { text: 'Pump 1 drive' }],
    ['2:1:85', { real: 12.5 }], // AV1 motor_rated_current
    ['2:2:85', { real: 10 }], // AV2 accel_time
    ['2:4:85', { real: 50 }], // AV4 max_frequency
    ['19:1:85', { unsigned: 2 }], // MSV1 control_place
    ['3:1:85', { enumerated: 1 }], // BI1 run_state
])
const writes: Array<{ key: string; priority: number | null }> = []

function encodeValue(v: SimValue): number[] {
    if ('real' in v) {
        const b = Buffer.alloc(4)
        b.writeFloatBE(v.real)
        return [0x44, ...b]
    }
    if ('unsigned' in v) return v.unsigned > 255 ? [0x22, v.unsigned >> 8, v.unsigned & 0xff] : [0x21, v.unsigned]
    if ('enumerated' in v) return [0x91, v.enumerated]
    const text = Buffer.from(v.text, 'utf8')
    return [0x75, text.length + 1, 0x00, ...text]
}

function frame(apdu: number[]): Buffer {
    const body = [0x01, 0x00, ...apdu]
    return Buffer.from([0x81, 0x0a, 0, body.length + 4, ...body])
}

const sim = dgram.createSocket('udp4')
sim.on('message', (msg, rinfo) => {
    // Имитатор без маршрутизации: BVLC (4) + NPDU; Who-Is — глобальной рассылкой (DNET 0xFFFF, DLEN 0, hop count)
    let p = msg[5] & 0x20 ? 6 + 3 + msg[8] + 1 : 6
    const apduType = msg[p] >> 4
    const reply = (apdu: number[]) => sim.send(frame(apdu), rinfo.port, rinfo.address)
    if (apduType === 1 && msg[p + 1] === 8) {
        // Who-Is → I-Am (maxAPDU 1476, segmentation none, vendor 999) — как широковещательный:
        // на порт 47808-аналог (CLIENT_PORT), а не на порт, с которого пришёл Who-Is
        for (const instance of [INSTANCE, MUTE_INSTANCE]) {
            const id = 8 * 0x400000 + instance
            const iAm = [0x10, 0x00, 0xc4, id >>> 24, (id >> 16) & 0xff, (id >> 8) & 0xff, id & 0xff, 0x22, 0x05, 0xc4, 0x91, 0x03, 0x22, 0x03, 0xe7]
            sim.send(frame(iAm), CLIENT_PORT, '127.0.0.1')
        }
        return
    }
    if (apduType !== 0) return
    const invokeId = msg[p + 2]
    const service = msg[p + 3]
    p += 4
    assert.equal(msg[p], 0x0c) // [0] objectIdentifier
    const objectIdBytes = [...msg.subarray(p + 1, p + 5)]
    const objectId = msg.readUInt32BE(p + 1)
    p += 5
    const propLen = msg[p] & 0x07
    const property = msg.readUIntBE(p + 1, propLen)
    p += 1 + propLen
    const key = `${Math.floor(objectId / 0x400000)}:${objectId % 0x400000}:${property}`
    if (objectId === 8 * 0x400000 + MUTE_INSTANCE) return // отвечает на Who-Is, но молчит на чтение
    if (service === 12) {
        const value = objects.get(key)
        if (!value) return reply([0x50, invokeId, 12, 0x91, 1, 0x91, 31]) // object: unknown-object
        const prop = property > 255 ? [0x1a, property >> 8, property & 0xff] : [0x19, property]
        reply([0x30, invokeId, 12, 0x0c, ...objectIdBytes, ...prop, 0x3e, ...encodeValue(value), 0x3f])
        return
    }
    if (service === 15) {
        assert.equal(msg[p], 0x3e) // [3] opening
        const tag = msg[p + 1]
        const value: SimValue = tag === 0x44 ? { real: msg.readFloatBE(p + 2) } : tag >> 4 === 9 ? { enumerated: msg[p + 2] } : { unsigned: msg[p + 2] }
        const valueLen = tag === 0x44 ? 4 : tag & 0x07
        p += 2 + valueLen
        assert.equal(msg[p], 0x3f) // [3] closing
        const priority = p + 1 < msg.length && msg[p + 1] === 0x49 ? msg[p + 2] : null
        if (key.startsWith('3:')) return reply([0x50, invokeId, 15, 0x91, 2, 0x91, 40]) // property: write-access-denied
        objects.set(key, value)
        writes.push({ key, priority })
        reply([0x20, invokeId, 15])
    }
})

// --- проверка ---------------------------------------------------------------

async function main() {
    await new Promise<void>((r) => sim.bind(DEVICE_PORT, '127.0.0.1', r))
    const profile = ProfileSchema.parse(JSON.parse(readFileSync('examples/profiles/acme.bx-200@1.0.0.json', 'utf8')))
    const env = EnvironmentSchema.parse({
        id: '11111111-1111-4111-8111-111111111111',
        kind: 'bacnet-ip',
        link: { type: 'ip', interfaceName: 'lo', network: '127.0.0.1/32' },
        protocol: { localPort: CLIENT_PORT, port: DEVICE_PORT, timeout: 400, retries: 0 },
        scan: { timeout: 400 },
    })
    const driver = new BacnetDriver(env)
    await driver.start()
    assert.equal(driver.getStatus().state, 'connected')

    // Сканирование: Who-Is → I-Am → опознание по объекту device
    // I-Am пришли на прослушивающий порт, ответы на чтение — на порт отправки запросов
    const started = Date.now()
    const found = await driver.scan(driver.parseScanRequest({ timeout: 400 }), [profile], new AbortController().signal)
    assert.equal(found.length, 2)
    const mute = found.find((f) => (f.address as BacnetIpAddress).deviceInstance === MUTE_INSTANCE)!
    assert.equal(mute.identification.method, null, 'молчащее устройство найдено, но не опознано')
    // Who-Is 400 мс + опознание; молчащее — один таймаут, без перебора всех свойств
    assert.ok(Date.now() - started < 2000, `сканирование заняло ${Date.now() - started} мс`)
    found.splice(found.indexOf(mute), 1)
    const address = found[0].address as BacnetIpAddress
    assert.equal(address.deviceInstance, INSTANCE)
    assert.equal(found[0].identification.method, 'identity')
    assert.deepEqual(found[0].identification.candidates, ['acme.bx-200@1.0.0'])
    assert.equal(found[0].identification.identity?.vendorId, 999)

    // Чтение: REAL, UNSIGNED (multiState), ENUMERATED (binary), строка объекта device
    const all = [...profile.configuration.parameters, ...profile.monitoring.parameters]
    const pick = (...keys: string[]) => keys.map((k) => all.find((p) => p.key === k)!)
    const target = { address, profile }
    const read = await driver.readMany(target, pick('motor_rated_current', 'control_place', 'run_state', 'device_model'), { priority: 'user' })
    const value = (k: string) => {
        const r = read.get(k)!
        assert.ok(r.ok, `${k}: ${!r.ok && r.error.message}`)
        return r.value
    }
    assert.equal(value('motor_rated_current'), 12.5)
    assert.equal(value('control_place'), 2)
    assert.equal(value('run_state'), 1)
    assert.equal(value('device_model'), 'BX-200')

    // Запись: REAL с приоритетом (analogValue — командуемый), чтение обратно
    const [accel] = pick('accel_time')
    const w = await driver.writeMany(target, [{ parameter: accel, value: 5.5 }], { priority: 'user' })
    assert.ok(w.get('accel_time')!.ok)
    assert.deepEqual(writes.at(-1), { key: '2:2:85', priority: 16 })
    const back = await driver.readMany(target, [accel], { priority: 'user' })
    assert.deepEqual(back.get('accel_time'), { ok: true, value: 5.5 })

    // Ошибка устройства: неизвестный объект → DeviceExceptionError с текстом BACnet
    const missing = { ...accel, key: 'missing', address: { bacnet: { objectType: 'analogValue' as const, instance: 99, property: 'presentValue' as const } } }
    const err = (await driver.readMany(target, [missing], { priority: 'user' })).get('missing')!
    assert.ok(!err.ok && isDeviceExceptionError(err.error))
    assert.match(err.error.message, /unknown-object/)

    // Нет ответа → таймаут
    const silent = { ...address, port: DEVICE_PORT + 10 }
    const t = (await driver.readMany({ address: silent, profile }, [accel], { priority: 'user' })).get('accel_time')!
    assert.ok(!t.ok && isProtocolError(t.error, 'timeout'))

    await driver.dispose()
    assert.equal(driver.getStatus().state, 'stopped')
    sim.close()
    console.log('bacnet driver: ok')
}

main().catch((e) => {
    console.error(e)
    sim.close()
    process.exit(1)
})
