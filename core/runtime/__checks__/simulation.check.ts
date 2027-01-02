// Самопроверка имитации проекта: устройства по RTU, TCP и BACnet отвечают значениями проекта, записанное в имитаторы
// не попадает в файл, журнал и настройки линий, прочитанное с настоящего устройства не теряется.
// npx tsx core/runtime/__checks__/simulation.check.ts
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { BenchServer } from '@core/bench/BenchServer'
import { getProfileFilePath } from '@core/config/paths'
import { BenchServerSessionSchema, isReadable, resolveProfile, type ParameterValue } from '@core/models'
import { loadProjectById, readWriteJournal, writeProjectFile } from '@core/projects'
import { projectRuntimes } from '@core/runtime/ProjectRuntime'
import { diffConfiguration } from '@core/values'

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-simulation-'))

const [PROJECT, RTU, TCP, BACNET, STV900, ATV600, STV630, BX200] = Array.from({ length: 8 }, () => randomUUID())
const SERIAL = '/dev/ff-check-no-such-port'

async function freePort(): Promise<number> {
    const probe = net.createServer()
    await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r))
    const { port } = probe.address() as net.AddressInfo
    await new Promise((r) => probe.close(r))
    return port
}

async function main() {
    const codes = ['systeme-electric.stv900', 'schneider-electric.atv600', 'systeme-electric.stv630', 'acme.bx-200']
    for (const code of codes) {
        const file = getProfileFilePath(code, '1.0.0')
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.copyFileSync(path.resolve(`examples/profiles/${code}@1.0.0.json`), file)
    }

    // «Настоящее» устройство — STV630 на сервере стенда: до имитации проект читает его по TCP
    const port = await freePort()
    const bench = new BenchServer(
        BenchServerSessionSchema.parse({
            id: randomUUID(), role: 'server', link: { kind: 'modbus-tcp', port, listen: 'local' },
            devices: [{ id: STV630, unit: 1, profile: 'systeme-electric.stv630@1.0.0' }],
        }),
        () => undefined
    )
    await bench.connect(false)

    const now = new Date().toISOString()
    const device = (id: string, code: string, protocol: string, address: object, values: Record<string, ParameterValue> = {}) => ({
        id, name: code, protocols: [protocol], address, profileRef: `${code}@1.0.0`, discovery: { method: 'manual', at: now }, values,
    })
    await writeProjectFile({
        formatVersion: '3.0',
        meta: { projectId: PROJECT, name: 'Имитация', createdAt: now, modifiedAt: now, autosave: false },
        environments: [
            { id: RTU, kind: 'modbus-rtu', link: { type: 'serial', port: SERIAL, baudRate: 19200, dataBits: 8, parity: 'none', stopBits: 1 } },
            { id: TCP, kind: 'modbus-tcp', link: { type: 'ip', interfaceName: 'lo', network: '127.0.0.0/8' } },
            { id: BACNET, kind: 'bacnet-ip', link: { type: 'ip', interfaceName: 'lo', network: '127.0.0.0/8' }, protocol: { localPort: 47894, port: 47895 } },
        ],
        devices: [
            device(STV900, codes[0], 'modbus-rtu', { slaveId: 1 }, { p00_11: 33.5 }),
            device(ATV600, codes[1], 'modbus-tcp', { host: '127.0.0.9', unitId: 248 }),
            device(STV630, codes[2], 'modbus-tcp', { host: '127.0.0.1', port, unitId: 1 }),
            device(BX200, codes[3], 'bacnet-ip', { host: '127.0.0.20', deviceInstance: 200, route: { network: 5, mac: '0a' } }),
        ],
        canvas: {
            wires: [[RTU, STV900, 'modbus-rtu'], [TCP, ATV600, 'modbus-tcp'], [ATV600, STV630, 'modbus-tcp'], [BACNET, BX200, 'bacnet-ip']].map(
                ([a, b, kind]) => ({ id: randomUUID(), kind, a, b })
            ),
        },
    })

    await projectRuntimes.open(PROJECT)
    const rt = projectRuntimes.require(PROJECT)
    const off = rt.subscribe(() => undefined)
    const snap = () => rt.requireSnapshot()
    const stored = (id: string) => snap().project.devices.find((d) => d.id === id)!
    const live = (id: string, key: string) => snap().values[id]?.[key]?.value

    // --- до имитации: прочитано с «настоящего» устройства, в файл ещё не сохранено ---
    assert.equal(snap().simulation, null)
    await assert.rejects(rt.simulate(STV630, { running: true, fault: false }), { code: 'conflict' }, 'без имитации состояние не задать')
    await bench.setParameter(STV630, 'f0_03', 1)
    assert.equal((await rt.read(STV630, { keys: ['f0_03'] })).values.f0_03.value, 1)
    await rt.disconnect(BACNET)

    // --- имитация: все линии отвечают, порты не нужны ---
    await rt.setSimulation(true)
    assert.deepEqual(snap().simulation, { written: { [STV900]: {}, [ATV600]: {}, [STV630]: {}, [BX200]: {} } })
    for (const id of [RTU, TCP, BACNET]) assert.equal(snap().connections[id].state, 'connected', 'подключаются и отключённые, и без порта')
    assert.equal(stored(STV630).values.f0_03, 1, 'прочитанное до имитации осталось в проекте')
    assert.equal(rt.getSummary()?.simulation, true)

    // Имитатор = проект: сверка без расхождений по всем параметрам, включая масштабы по вариантам (ATV600)
    for (const id of [STV900, ATV600, STV630, BX200]) {
        const d = stored(id)
        const { values, errors } = await rt.read(id, { section: 'configuration' })
        assert.deepEqual(errors, {}, d.name)
        const read = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.value]))
        const profile = resolveProfile(snap().profiles[d.profileRef!], (key) => (typeof read[key] === 'number' ? read[key] : undefined))
        const drift = diffConfiguration(profile, d.values, read)
        assert.deepEqual(drift.rows.map((r) => `${r.parameter.key}: ${r.project} ≠ ${r.device}`), [], d.name)
        assert.equal(drift.unread, 0, d.name)
        assert.equal(Object.keys(values).length, profile.configuration.parameters.filter((p) => isReadable(p)).length)
        assert.deepEqual((await rt.read(id, { section: 'monitoring' })).errors, {}, `${d.name}: мониторинг`)
    }
    assert.equal(live(STV900, 'p00_11'), 33.5)
    assert.equal(snap().dirty, true, 'чтение до имитации')
    await rt.save()
    assert.equal(snap().dirty, false)

    // --- запись: имитатор хранит, проект, журнал и линия — нет ---
    const wrote = await rt.write(STV900, { p00_11: 40, p14_00: 7, comm_command: 1 })
    assert.ok(Object.values(wrote.results).every((r) => r.ok), JSON.stringify(wrote.results))
    assert.deepEqual(wrote.connectionChanges, [])
    assert.equal(live(STV900, 'p00_11'), 40)
    assert.deepEqual(stored(STV900).address, { slaveId: 1 }, 'адрес записан в имитатор, в проекте — прежний')
    assert.deepEqual(stored(STV900).values, { p00_11: 33.5 })
    assert.deepEqual(snap().simulation?.written[STV900], { p00_11: 40, p14_00: 7 }, 'команда среди записанного не запоминается')
    await rt.write(STV900, { p14_00: 1 })
    assert.deepEqual(snap().simulation?.written[STV900], { p00_11: 40 }, 'вернули как в проекте — переносить нечего')
    await rt.read(STV900, { section: 'configuration' })
    assert.equal(snap().dirty, false, 'имитация проект не меняет')

    // --- состояние и показания ---
    await rt.simulate(STV900, { running: true, fault: false })
    assert.equal(snap().devices[STV900].run, 'running')
    await rt.simulate(STV900, { running: true, fault: true })
    assert.deepEqual([snap().devices[STV900].run, snap().devices[STV900].fault, live(STV900, 'p07_27')], ['stopped', true, 1])
    await rt.simulate(STV900, { running: false, fault: false })
    await rt.simulate(BX200, { running: true, fault: false })
    assert.equal(snap().devices[BX200].run, 'running', 'BACnet за маршрутизатором')
    await rt.simulate(BX200, { key: 'output_frequency', value: 42.5 })
    assert.equal(live(BX200, 'output_frequency'), 42.5)
    await assert.rejects(rt.simulate(STV900, { key: 'state', value: 99 }), { code: 'value-invalid' })

    // --- отсоединённое и возвращённое на линию устройство помнит записанное; отмена не откатывает прочитанное ---
    await rt.detachDevice(STV900)
    await rt.undo()
    assert.equal((await rt.read(STV900, { keys: ['p00_11'] })).values.p00_11.value, 40)
    assert.equal(stored(STV630).values.f0_03, 1)

    // --- линии нужны поиску и перебору скорости ---
    assert.throws(() => rt.validateScanRequest(RTU, {}), { code: 'conflict' })
    await assert.rejects(rt.detectSerialFormat(RTU, SERIAL, new AbortController().signal, () => undefined), { code: 'conflict' })
    assert.equal(snap().connections[RTU].state, 'connected', 'отказ линию не отключает')

    // --- обратно к оборудованию ---
    await rt.save()
    await rt.setSimulation(false)
    assert.equal(snap().simulation, null)
    assert.equal(snap().connections[BACNET].enabled, false, 'была отключена до имитации')
    assert.equal(snap().connections[RTU].state, 'error', 'настоящего порта нет')
    assert.equal(live(STV900, 'p00_11'), undefined)
    assert.equal((await rt.read(STV630, { keys: ['f0_03'] })).values.f0_03.value, 1, 'снова настоящее устройство')
    await rt.write(STV630, { f0_03: 0 })
    // Журнал дописывается в фоне; записанного в имитации в нём нет
    for (let i = 0; i < 40 && (await readWriteJournal(PROJECT)).length === 0; i++) await new Promise((r) => setTimeout(r, 50))
    assert.deepEqual((await readWriteJournal(PROJECT)).map((e) => [e.key, e.before, e.value]), [['f0_03', 1, 0]])
    const { project } = await loadProjectById(PROJECT)
    assert.deepEqual(project.devices.map((d) => d.values), [{ p00_11: 33.5 }, {}, { f0_03: 1 }, {}], 'в файле — только оборудование')

    off()
    await projectRuntimes.closeAll()
    await bench.disconnect()
    fs.rmSync(process.env.DATA_DIR!, { recursive: true, force: true })
    console.log('simulation: ok')
    process.exit(0)
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
