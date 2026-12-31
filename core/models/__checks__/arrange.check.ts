// Самопроверка «Упорядочить схему»: npx tsx core/models/__checks__/arrange.check.ts
import assert from 'node:assert/strict'
import { ProjectSchema, arrangeCanvas, getLineBands, getRowsOrigin } from '../project.schema'
import { DEVICE_SIZE, HOST_H, NOTE_WIDTH, ROW_LIMIT, hostWidth, noteHeight, rectsOverlap, type Rect } from '../canvas'

const ENV = '11111111-1111-4111-8111-111111111111'
const PID = '22222222-2222-4222-8222-222222222222'
const NOTE = '33333333-3333-4333-8333-333333333333'
const D = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`
const W = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = '2026-12-30T00:00:00.000Z'

const device = (n: number, slaveId: number | null) => ({
    id: D(n),
    name: `d${n}`,
    protocols: ['modbus-rtu'],
    address: slaveId === null ? null : { slaveId },
    profileRef: null,
    discovery: { method: 'manual', at: now },
    // Все в одной точке: расстановка должна развести
    position: { x: 0, y: 0 },
})

// Линия ПК → D2 → D1 (порядок цепочки, а не списка); D3–D4 соединены вне линии; D5 одиночный
const project = ProjectSchema.parse({
    formatVersion: '3.0',
    meta: { projectId: PID, name: 'p', createdAt: now, modifiedAt: now },
    environments: [{ id: ENV, kind: 'modbus-rtu', link: { type: 'serial', port: 'COM1', baudRate: 19200, dataBits: 8, parity: 'none', stopBits: 1 } }],
    devices: [device(1, 1), device(2, 2), device(3, null), device(4, null), device(5, null)],
    canvas: {
        host: { x: 0, y: 0 },
        wires: [
            { id: W(1), kind: 'modbus-rtu', a: ENV, b: D(2) },
            { id: W(2), kind: 'modbus-rtu', a: D(2), b: D(1) },
            { id: W(3), kind: 'modbus-rtu', a: D(3), b: D(4) },
        ],
        notes: [{ id: NOTE, text: 'заметка', position: { x: 0, y: 0 } }],
    },
})

const moved = arrangeCanvas(project)
const at = (id: string) => moved[id] ?? project.devices.find((d) => d.id === id)?.position
const origin = getRowsOrigin(project)

// Линия — первый ряд, в порядке цепочки от порта
assert.deepEqual(at(D(2)), origin)
assert.equal(at(D(1))!.y, origin.y)
assert.ok(at(D(1))!.x > at(D(2))!.x)

// Вне линий — следующий ряд: соединённые рядом, одиночный за ними
assert.ok(at(D(3))!.y > origin.y)
assert.equal(at(D(4))!.y, at(D(3))!.y)
assert.equal(at(D(5))!.y, at(D(3))!.y)
assert.ok(at(D(3))!.x < at(D(4))!.x && at(D(4))!.x < at(D(5))!.x)

// Ничего не накладывается: ПК, устройства, комментарий (лежал на ПК — переехал)
assert.ok(NOTE in moved)
const rects: Rect[] = [
    { ...project.canvas.host, w: hostWidth(1), h: HOST_H },
    ...project.devices.map((d) => ({ ...at(d.id)!, ...DEVICE_SIZE })),
    { ...moved[NOTE], w: NOTE_WIDTH, h: noteHeight('заметка') },
]
rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => assert.ok(!rectsOverlap(a, b), `наложение ${i}`)))

// Повторный вызов на упорядоченной схеме ничего не двигает
const arranged = {
    ...project,
    devices: project.devices.map((d) => ({ ...d, position: at(d.id)! })),
    canvas: { ...project.canvas, notes: [{ ...project.canvas.notes[0], position: moved[NOTE] }] },
}
assert.deepEqual(arrangeCanvas(arranged), {})

// Длинная линия переносится по ROW_LIMIT
const many = Array.from({ length: ROW_LIMIT + 1 }, (_, i) => device(10 + i, i + 1))
const long = ProjectSchema.parse({
    ...project,
    devices: many,
    canvas: {
        host: { x: 0, y: 0 },
        notes: [],
        wires: many.map((d, i) => ({ id: W(10 + i), kind: 'modbus-rtu', a: i === 0 ? ENV : many[i - 1].id, b: d.id })),
    },
})
const wrapped = arrangeCanvas(long)
assert.equal(wrapped[many[ROW_LIMIT].id].x, origin.x)
assert.ok(wrapped[many[ROW_LIMIT].id].y > wrapped[many[0].id].y)

// Рамки линий после расстановки: две линии и устройства вне линий — каждая рамка охватывает свои устройства,
// не задевает чужие, ПК и соседнюю рамку
const ENV2 = '44444444-4444-4444-8444-444444444444'
const two = ProjectSchema.parse({
    ...project,
    devices: [device(1, 1), device(2, 2), device(3, null), device(4, null), device(5, 5)],
    environments: [
        ...project.environments,
        { id: ENV2, kind: 'modbus-rtu', link: { type: 'serial', port: 'COM2', baudRate: 19200, dataBits: 8, parity: 'none', stopBits: 1 } },
    ],
    canvas: { ...project.canvas, wires: [...project.canvas.wires, { id: W(4), kind: 'modbus-rtu', a: ENV2, b: D(5) }] },
})
const placed2 = arrangeCanvas(two)
const at2 = (id: string) => placed2[id] ?? two.devices.find((d) => d.id === id)?.position
const bands = getLineBands(two, at2)
assert.equal(bands.length, 2)
const members: Record<string, string[]> = { [ENV]: [D(1), D(2)], [ENV2]: [D(5)] }
const inside = (outer: Rect, r: Rect) => r.x >= outer.x && r.y >= outer.y && r.x + r.w <= outer.x + outer.w && r.y + r.h <= outer.y + outer.h
for (const band of bands) {
    for (const d of two.devices) {
        const r = { ...at2(d.id)!, ...DEVICE_SIZE }
        if (members[band.environmentId].includes(d.id)) assert.ok(inside(band, r), `рамка не охватывает ${d.name}`)
        else assert.ok(!rectsOverlap(band, r, 0), `рамка задевает ${d.name}`)
    }
    assert.ok(!rectsOverlap(band, { ...two.canvas.host, w: hostWidth(2), h: HOST_H }, 0), 'рамка задевает ПК')
}
assert.ok(!rectsOverlap(bands[0], bands[1], 0), 'рамки линий накладываются')

console.log('arrange.check: ok')
