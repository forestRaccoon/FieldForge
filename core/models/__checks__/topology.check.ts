// Самопроверка правил схемы: npx tsx core/models/__checks__/topology.check.ts
import assert from 'node:assert/strict'
import {
    ProjectSchema,
    checkTopology,
    getDeviceLines,
    getWireRoute,
    removeNodeWires,
    upgradeProjectDocument,
    parseProjectDocument,
} from '../project.schema'
import { findFreeSpot, isFree, placeInRows, DEVICE_SIZE } from '../canvas'

const ENV = '11111111-1111-4111-8111-111111111111'
const ENV2 = '22222222-2222-4222-8222-222222222222'
const D1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const D2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const D3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const W = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = '2026-10-14T00:00:00.000Z'

const env = (id: string, port: string) => ({ id, kind: 'modbus-rtu', link: { type: 'serial', port, baudRate: 19200, dataBits: 8, parity: 'none', stopBits: 1 } })
const device = (id: string, slaveId: number | null, protocols = ['modbus-rtu']) => ({
    id,
    name: id.slice(0, 2),
    protocols,
    address: slaveId === null ? null : { slaveId },
    profileRef: null,
    discovery: { method: 'manual', at: now },
})
const project = (extra: Record<string, unknown>) =>
    ProjectSchema.parse({
        formatVersion: '3.0',
        meta: { projectId: ENV2, name: 'p', createdAt: now, modifiedAt: now },
        environments: [env(ENV, 'COM1')],
        ...extra,
    })

// Цепочка ПК → D1 → D2: обе на линии; D3 соединён только с D2 по другой ветке — тоже на линии
const p = project({
    devices: [device(D1, 1), device(D2, 2), device(D3, null)],
    canvas: { wires: [{ id: W(1), kind: 'modbus-rtu', a: ENV, b: D1 }, { id: W(2), kind: 'modbus-rtu', a: D1, b: D2 }] },
})
const lines = getDeviceLines(p)
assert.equal(lines.get(D1), ENV)
assert.equal(lines.get(D2), ENV)
assert.equal(lines.has(D3), false, 'без провода к ПК устройство не опрашивается')

// Путь записи ПК → D1 → D2: оба провода по порядку от ПК; провод, записанный от устройства к ПК, — reverse
assert.deepEqual(getWireRoute(p, ENV, D2), [{ wireId: W(1), reverse: false }, { wireId: W(2), reverse: false }])
const flipped = { ...p, canvas: { ...p.canvas, wires: [p.canvas.wires[0], { ...p.canvas.wires[1], a: D2, b: D1 }] } }
assert.deepEqual(getWireRoute(flipped, ENV, D2), [{ wireId: W(1), reverse: false }, { wireId: W(2), reverse: true }])
assert.deepEqual(getWireRoute(p, ENV, D3), [], 'без пути к ПК — пусто')

// Устройства соединены между собой, но не с ПК — вне линии
const island = project({
    devices: [device(D1, 1), device(D2, 2)],
    canvas: { wires: [{ id: W(1), kind: 'modbus-rtu', a: D1, b: D2 }] },
})
assert.equal(getDeviceLines(island).size, 0)

// Разные протоколы соединять нельзя; протокол должен быть у устройства
const tcp = { ...p, canvas: { ...p.canvas, wires: [{ id: W(9), kind: 'modbus-tcp' as const, a: D1, b: D3 }] } }
assert.ok(checkTopology(tcp).length > 0)
const wrongPort = { ...p, canvas: { ...p.canvas, wires: [{ id: W(9), kind: 'canopen' as const, a: ENV, b: D3 }] } }
assert.equal(checkTopology(wrongPort)[0]?.code, 'portKind')

// Линия не может идти к двум портам ПК
const twoPorts = {
    ...p,
    environments: [...p.environments, ProjectSchema.parse({ ...project({}), environments: [env(ENV2, 'COM2')] }).environments[0]],
    canvas: { ...p.canvas, wires: [...p.canvas.wires, { id: W(3), kind: 'modbus-rtu' as const, a: D2, b: ENV2 }] },
}
assert.ok(checkTopology(twoPorts).some((i) => i.code === 'twoPorts' && i.message.includes('двум портам')))

// Один COM-порт — один протокол
assert.equal(ProjectSchema.safeParse({ ...p, environments: [env(ENV, 'COM1'), env(ENV2, 'COM1')] }).success, false)

// Подключённому устройству нужен уникальный адрес
const noAddr = { ...p, canvas: { ...p.canvas, wires: [...p.canvas.wires, { id: W(4), kind: 'modbus-rtu' as const, a: D2, b: D3 }] } }
assert.equal(ProjectSchema.safeParse(noAddr).success, false)
const dupAddr = { ...noAddr, devices: [p.devices[0], p.devices[1], { ...p.devices[2], address: { slaveId: 2 } }] }
assert.equal(ProjectSchema.safeParse(dupAddr).success, false)

// Миграция 2.0: устройства цепочкой к единственному окружению, места без наложений
const legacy = {
    formatVersion: '2.0',
    meta: { projectId: ENV2, name: 'old', createdAt: now, modifiedAt: now },
    environments: [env(ENV, 'COM1')],
    devices: [
        { ...device(D1, 1), protocols: undefined, environmentId: ENV },
        { ...device(D2, 2), protocols: undefined, environmentId: ENV },
    ],
}
const upgraded = parseProjectDocument(legacy)
assert.ok(upgraded.ok, JSON.stringify(upgraded))
if (upgraded.ok) {
    assert.equal(getDeviceLines(upgraded.project).size, 2)
    const [a, b] = upgraded.project.devices.map((d) => ({ ...d.position, ...DEVICE_SIZE }))
    assert.ok(isFree(a, [b]))
}
const current = { formatVersion: '3.0' }
assert.equal(upgradeProjectDocument(current), current, 'документ 3.0 не меняется')

// Расстановка «этажами»: 20 устройств — 4 ряда по 6, без наложений; свободное место рядом с занятым
const spots = placeInRows([], { x: 0, y: 0 }, 20)
assert.equal(new Set(spots.map((s) => s.y)).size, 4)
const rects = spots.map((s) => ({ ...s, ...DEVICE_SIZE }))
rects.forEach((r, i) => assert.ok(isFree(r, rects.filter((_, j) => j !== i))))
assert.ok(isFree({ ...findFreeSpot(rects, { x: 10, y: 10 }), ...DEVICE_SIZE }, rects))

// Удаление устройства из середины цепочки ПК → D1 → D2 → D3: линия не рвётся
{
    const chain = [
        { id: W(1), kind: 'modbus-rtu' as const, a: ENV, b: D1 },
        { id: W(2), kind: 'modbus-rtu' as const, a: D1, b: D2 },
        { id: W(3), kind: 'modbus-rtu' as const, a: D2, b: D3 },
    ]
    let n = 10
    const healed = removeNodeWires(chain, D2, () => W(n++))
    assert.equal(healed.length, 2)
    assert.ok(healed.some((w) => [w.a, w.b].sort().join() === [D1, D3].sort().join() && w.kind === 'modbus-rtu'))
    assert.equal(removeNodeWires(chain, D3, () => W(n++)).length, 2, 'конец цепочки — просто снимается провод')
    // Звезда: у узла три соседа — соединяются цепочкой, без дубликатов
    const star = [chain[0], { ...chain[1], a: D1, b: D2 }, { id: W(4), kind: 'modbus-rtu' as const, a: D1, b: D3 }]
    assert.equal(removeNodeWires(star, D1, () => W(n++)).length, 2)
}

console.log('topology: ok')
