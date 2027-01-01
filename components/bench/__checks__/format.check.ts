// Самопроверка форматов стенда связи: npx tsx components/bench/__checks__/format.check.ts
import assert from 'node:assert/strict'
import type { BenchPoll } from '@core/models'
import { benchCells, formatWords, parseCellInput } from '@components/bench/format'

const ABCD = { swapBytes: false, swapWords: false }
const CDAB = { swapBytes: false, swapWords: true }
const poll = (over: Partial<BenchPoll>) => ({ area: 'holding' as const, start: 0, count: 1, format: 'u16' as const, byteOrder: ABCD, ...over })

// Одно слово: как прочитано, со знаком, hex и биты
assert.equal(formatWords([0xffff], poll({})), '65535')
assert.equal(formatWords([0xffff], poll({ format: 's16' })), '-1')
assert.equal(formatWords([0x1a], poll({ format: 'hex' })), '0x001A')
assert.equal(formatWords([0x00f1], poll({ format: 'bin' })), '0000 0000 1111 0001')

// 32 бита: 1.5f = 0x3FC00000; CDAB — слова наоборот
assert.equal(formatWords([0x3fc0, 0x0000], poll({ format: 'f32' })), '1.5')
assert.equal(formatWords([0x0000, 0x3fc0], poll({ format: 'f32', byteOrder: CDAB })), '1.5')
assert.equal(formatWords([0x0001, 0x0000], poll({ format: 'u32' })), '65536')
assert.equal(formatWords([0xffff, 0xfffe], poll({ format: 's32' })), '-2')

// Ячейки: шаг по формату, хвост короче формата — «—», не прочитано — пусто
const cells = benchCells(poll({ start: 100, count: 5, format: 'u32' }), [0, 1, 0, 2, 7])
assert.deepEqual(cells.map((c) => [c.address, c.text, c.words]), [[100, '1', 2], [102, '2', 2], [104, '—', 1]])
assert.equal(benchCells(poll({ count: 2 }), null)[1].text, '')
assert.deepEqual(benchCells(poll({ area: 'coil', start: 8, count: 2 }), [1, 0]).map((c) => c.text), ['1', '0'])

// Ввод → слова; вне диапазона и не число — null
assert.deepEqual(parseCellInput('1234', poll({})), [1234])
assert.deepEqual(parseCellInput('-1', poll({ format: 's16' })), [0xffff])
assert.equal(parseCellInput('-1', poll({})), null)
assert.equal(parseCellInput('65536', poll({})), null)
assert.equal(parseCellInput('1.5', poll({})), null, 'целый формат — без дробей')
assert.deepEqual(parseCellInput('0x1A', poll({ format: 'hex' })), [0x1a])
assert.deepEqual(parseCellInput('1111 0001', poll({ format: 'bin' })), [0xf1])
assert.deepEqual(parseCellInput('1,5', poll({ format: 'f32' })), [0x3fc0, 0x0000], 'запятая — тоже десятичный разделитель')
assert.deepEqual(parseCellInput('1.5', poll({ format: 'f32', byteOrder: CDAB })), [0x0000, 0x3fc0])
assert.deepEqual(parseCellInput('1', poll({ area: 'coil' })), [1])
assert.equal(parseCellInput('2', poll({ area: 'coil' })), null)
assert.equal(parseCellInput('', poll({})), null)

console.log('bench format: ok')
