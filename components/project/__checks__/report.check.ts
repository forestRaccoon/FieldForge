// Самопроверка акта ПНР: состояние параметров по журналу и CSV. npx tsx components/project/__checks__/report.check.ts
import assert from 'node:assert/strict'
import { parseProfileDocument, type Project } from '@core/models'
import { buildReport, toCsv } from '@components/project/report'

const L = (s: string) => ({ ru: s, en: s })
const param = (key: string, register: number) => ({
    key, group: 'g', name: L(key), address: { modbus: { area: 'holding', register } },
    type: { kind: 'int', size: 2, signed: false }, access: 'rw', valueType: 'numeric', unit: L('Гц'),
})
const parsed = parseProfileDocument({
    schemaVersion: '2.0', id: '6f0c3f1a-1b2c-4d3e-8f40-5a6b7c8d9e04', code: 'acme.report', version: '1.0.0', vendor: 'ACME', model: 'R',
    type: L('VFD'), protocols: ['modbus-tcp'], defaults: { modbus: { slaveId: 1 } },
    configuration: { groups: [{ id: 'g', name: L('G') }], parameters: ['a', 'b', 'c', 'd', 'e'].map((k, i) => param(k, i)) },
})
assert.ok(parsed.ok)
const profile = parsed.profile
const D = '22222222-2222-4222-8222-222222222224'
const project = {
    environments: [],
    devices: [{ id: D, name: 'Насос', address: null, values: { a: 5, b: 7, d: 3, e: 4 } }],
} as unknown as Project

const [dev] = buildReport({
    project,
    lines: new Map(),
    profileOf: () => profile,
    edits: { [D]: { c: 1 } },
    live: { [D]: { b: { value: 8 }, e: { value: 4 } } },
    journal: [
        { at: 't1', deviceId: D, device: 'Насос', key: 'a', value: 4, ok: true },
        { at: 't2', deviceId: D, device: 'Насос', key: 'a', value: 5, ok: true },
        { at: 't3', deviceId: D, device: 'Насос', key: 'd', value: 3, ok: false },
    ],
    locale: 'ru',
})
const status = Object.fromEntries(dev.rows.map((r) => [r.key, r.status]))
// a — записано (последняя запись = значение проекта), b — на устройстве другое, c — правка не записана,
// d — запись не прошла и не прочитано, e — совпадает с прочитанным без записи
assert.deepEqual(status, { a: 'written', b: 'differs', c: 'unwritten', d: 'unknown', e: 'matches' })
assert.equal(dev.rows.find((r) => r.key === 'a')?.writtenAt, 't2')
assert.equal(dev.rows[0].unit, 'Гц')

assert.equal(toCsv([['a;b', 'c"d'], ['x', 'y']]), '﻿"a;b";"c""d"\r\nx;y\r\n')
console.log('report: ok')
