// Самопроверка сервера стенда: разбор запросов (01–06, 0F, 10, 2B, исключения 01/02/03), сервер TCP под настоящим клиентом,
// имитатор GD350A (отпечаток, 0x2B, «работа»/«авария», параметр в единицах), правка таблиц без потери значений. npx tsx core/bench/__checks__/server.check.ts
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { BenchServerSessionSchema } from '@core/models'
import { getProfileFilePath } from '@core/config/paths'
import { BenchServer } from '@core/bench/BenchServer'
import { ModbusMaster, TcpChannel, type ModbusSession } from '@core/protocols/modbus'
import { handleRequest, RegisterImage } from '@core/protocols/modbus/slave'

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-bench-server-'))

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex')
const req = (...bytes: number[]) => handleRequest(image, new Uint8Array(bytes))
const image = new RegisterImage()

function pureRequests(): void {
    image.define('holding', 0, 10)
    image.define('coil', 0, 16)
    assert.equal(hex(req(3, 0, 0, 0, 2).pdu), '030400000000')
    assert.equal(hex(req(3, 0, 5, 0, 10).pdu), '8302', 'за пределами определённого — 02')
    assert.equal(hex(req(3, 0, 0, 0, 0).pdu), '8303', 'количество 0 — 03')
    assert.equal(hex(req(3, 0, 0, 0, 126).pdu), '8303')
    assert.equal(hex(req(4, 0, 0, 0, 1).pdu), '8402', 'входных регистров нет')
    const w6 = req(6, 0, 3, 0x12, 0x34)
    assert.equal(hex(w6.pdu), '0600031234')
    assert.ok(w6.wrote)
    assert.equal(hex(req(16, 0, 0, 0, 2, 4, 0, 7, 0, 8).pdu), '1000000002')
    assert.deepEqual(image.read('holding', 0, 4), [7, 8, 0, 0x1234])
    assert.equal(hex(req(16, 0, 0, 0, 2, 3, 0, 7, 0).pdu), '9003', 'счётчик байтов не сходится')
    assert.equal(hex(req(5, 0, 1, 0xff, 0).pdu), '050001ff00')
    assert.equal(hex(req(5, 0, 1, 0x12, 0x34).pdu), '8503')
    assert.equal(hex(req(15, 0, 4, 0, 10, 2, 0b10101010, 0b11).pdu), '0f0004000a')
    // Катушки 0–15: 1 (05) и 4–13 = 0101010111 (0F) → младший бит вперёд: A2 3A
    assert.equal(hex(req(1, 0, 0, 0, 16).pdu), '0102a23a', 'биты упакованы младшим вперёд')
    assert.equal(hex(req(0x2b, 0x0e, 1, 0).pdu), 'ab01', 'без идентификации — 01')
    assert.equal(hex(req(7).pdu), '8701')
    image.deviceId = new Map([[0, 'ACME'], [4, 'X']])
    // Базовая категория (01) — только 0x00–0x02; обычная (02) — и 0x04; 04 — один объект; неизвестный начальный — с начала
    assert.equal(hex(req(0x2b, 0x0e, 1, 0).pdu), '2b0e0182000001' + '000441434d45', 'код 01 — без объекта 0x04')
    assert.equal(hex(req(0x2b, 0x0e, 1, 4).pdu), '2b0e0182000001' + '000441434d45', '0x04 вне базовой — с начала')
    assert.equal(hex(req(0x2b, 0x0e, 2, 0).pdu), '2b0e0282000002' + '000441434d45' + '040158')
    assert.equal(hex(req(0x2b, 0x0e, 4, 4).pdu), '2b0e0482000001' + '040158')
    assert.equal(hex(req(0x2b, 0x0e, 4, 1).pdu), 'ab02', 'нет объекта — 02')

    // Правка набора адресов: значения общих адресов переносятся
    const next = new RegisterImage()
    next.define('holding', 2, 4)
    next.copyFrom(image)
    assert.deepEqual(next.read('holding', 2, 4), [0, 0x1234, 0, 0])
}

async function freePort(): Promise<number> {
    const probe = net.createServer()
    await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r))
    const { port } = probe.address() as net.AddressInfo
    await new Promise((r) => probe.close(r))
    return port
}

const ID = '00000000-0000-4000-8000-0000000000b1'
const T1 = '00000000-0000-4000-8000-0000000000b2'
const T2 = '00000000-0000-4000-8000-0000000000b3'
const SIM = '00000000-0000-4000-8000-0000000000b4'

async function main() {
    pureRequests()

    const file = getProfileFilePath('invt.gd350a', '1.0.0')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.copyFileSync(path.resolve('examples/profiles/invt.gd350a@1.0.0.json'), file)

    const port = await freePort()
    const session = BenchServerSessionSchema.parse({
        id: ID,
        role: 'server',
        link: { kind: 'modbus-tcp', port, listen: 'local' },
        polls: [
            { id: T1, unit: 1, area: 'holding', start: 0, count: 10 },
            { id: T2, unit: 1, area: 'input', start: 100, count: 2 },
        ],
        devices: [{ id: SIM, unit: 2, profile: 'invt.gd350a@1.0.0' }],
    })
    const server = new BenchServer(session, () => undefined)
    await server.connect(false)
    assert.equal(server.state().status, 'connected')
    await server.write({ unit: 1, area: 'input', address: 100, values: [42, 43], multiple: false })
    await assert.rejects(server.write({ unit: 1, area: 'holding', address: 500, values: [1], multiple: false }), { code: 'bad-request' })

    const channel = new TcpChannel({ host: '127.0.0.1', port, connectTimeout: 1000 })
    const master = new ModbusMaster(channel, { timeout: 300, retries: 0 })
    await channel.start()
    const run = <T,>(fn: (s: ModbusSession) => Promise<T>) => master.run({ priority: 'user' }, fn)

    assert.deepEqual(await run((s) => s.readRegisters(1, 'input', 100, 2)), [42, 43])
    await run((s) => s.writeRegisters(1, 0, [7, 8]))
    assert.deepEqual(server.state().polls[T1].values?.slice(0, 2), [7, 8])
    await assert.rejects(run((s) => s.readRegisters(1, 'holding', 5, 10)), { exceptionCode: 2 })
    await assert.rejects(run((s) => s.readRegisters(9, 'holding', 0, 1)), { kind: 'timeout' }, 'чужой адрес — молчание')

    // Имитатор GD350A: отпечаток и 0x2B
    assert.deepEqual(await run((s) => s.readRegisters(2, 'holding', 8451, 1)), [416])
    const identity = await run((s) => s.readDeviceIdentification(2))
    // Программа спрашивает обычную категорию (код 02) — в ответе и название модели (0x04), по нему она опознаёт профиль
    assert.equal(identity.get(0), 'INVT')
    assert.equal(identity.get(4), 'Goodrive350A')
    assert.deepEqual(await run((s) => s.readRegisters(2, 'holding', 3, 1)), [5000], 'P00.03 = 50.00 Гц по умолчанию')
    const state = () => run((s) => s.readRegisters(2, 'holding', 8448, 1))
    const faultCode = () => run((s) => s.readRegisters(2, 'holding', 1819, 1))
    assert.deepEqual(await state(), [3], 'стоп — вариант вне «работы» и «аварии»')

    await server.apply({ ...session, devices: [{ ...session.devices[0], running: true }] })
    assert.deepEqual(await state(), [1])
    await server.apply({ ...session, devices: [{ ...session.devices[0], running: true, fault: true }] })
    assert.deepEqual(await state(), [4], 'авария останавливает')
    assert.deepEqual(await faultCode(), [1])
    await server.apply({ ...session, devices: [{ ...session.devices[0], running: true }] })
    assert.deepEqual([...(await state()), ...(await faultCode())], [1, 0])

    await server.setParameter(SIM, 'p17_01', 48.5)
    assert.deepEqual(await run((s) => s.readRegisters(2, 'holding', 4353, 1)), [4850])
    assert.equal(server.state().devices?.[SIM]?.p17_01, 48.5)
    await assert.rejects(server.setParameter(SIM, 'p17_01', 1e9), { code: 'bad-request' }, 'вне типа регистра')

    // Новая таблица — записанное раньше на месте
    await server.apply({ ...session, polls: [...session.polls, { ...session.polls[0], id: '00000000-0000-4000-8000-0000000000b5', start: 20 }] })
    assert.deepEqual(await run((s) => s.readRegisters(1, 'holding', 0, 2)), [7, 8])
    assert.deepEqual(await run((s) => s.readRegisters(2, 'holding', 4353, 1)), [4850])
    assert.ok(server.trafficSince(0).some((l) => l.dir === 'rx') && server.trafficSince(0).some((l) => l.dir === 'info'))

    await server.disconnect()
    assert.equal(server.state().status, 'stopped')
    await assert.rejects(run((s) => s.readRegisters(1, 'holding', 0, 1)))
    await channel.dispose()
    console.log('bench server: ok')
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
