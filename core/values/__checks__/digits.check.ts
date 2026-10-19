// Самопроверка разрядов digits (десятичных и полубайтовых): npx tsx core/values/__checks__/digits.check.ts
import assert from 'node:assert/strict'
import { parseProfileDocument, type DigitsParameter } from '@core/models'
import { asSingleDigitEnum, formatValue, getDigit, parseInput, setDigit, validateValue } from '@core/values'

const L = (s: string) => ({ ru: s, en: s })
const digit = (position: number, max: number) => ({
    position,
    name: L(`d${position}`),
    values: Object.fromEntries(Array.from({ length: max + 1 }, (_, i) => [String(i), L(String(i))])),
})

const parsed = parseProfileDocument({
    schemaVersion: '2.0',
    id: '00000000-0000-4000-8000-000000000001',
    code: 'test.digits',
    version: '1.0.0',
    vendor: 'Test',
    model: 'Digits',
    type: L('VFD'),
    category: 'vfd',
    protocols: ['modbus-rtu'],
    defaults: { modbus: { slaveId: 1, rtu: { baudRate: 9600, dataBits: 8, parity: 'none', stopBits: 1 } } },
    configuration: {
        groups: [{ id: 'g', name: L('g') }],
        parameters: [
            {
                key: 'hex', group: 'g', name: L('hex'), access: 'rw', valueType: 'digits', radix: 16,
                address: { modbus: { area: 'holding', register: 1 } }, type: { kind: 'int', size: 2, signed: false },
                digits: [digit(0, 7), digit(1, 1)], default: 0x01,
            },
            {
                key: 'dec', group: 'g', name: L('dec'), access: 'rw', valueType: 'digits',
                address: { modbus: { area: 'holding', register: 2 } }, type: { kind: 'int', size: 2, signed: false },
                digits: [digit(0, 2), digit(1, 1)],
            },
        ],
    },
})
assert.ok(parsed.ok, JSON.stringify(parsed))
const [hex, dec] = parsed.profile.configuration.parameters as DigitsParameter[]

// Полубайты: 0x17 = 23 — единицы 7, десятки 1
assert.equal(getDigit(0x17, 0, 16), 7)
assert.equal(getDigit(0x17, 1, 16), 1)
assert.equal(setDigit(0x17, 1, 0, 16), 0x07)
assert.equal(validateValue(hex, 0x17), null)
assert.deepEqual(validateValue(hex, 0x18), { code: 'invalid-digit', params: { position: 0, digit: 8 } })
assert.deepEqual(validateValue(hex, 0x117), { code: 'invalid-digit', params: { position: 2, digit: 1 } })
assert.equal(formatValue(hex, 0x17, 'ru').text, '0x17')
assert.deepEqual(parseInput(hex, '0x11'), { ok: true, value: 0x11 })
assert.deepEqual(parseInput(hex, '17'), { ok: true, value: 0x11 })

// Десятичные разряды — как раньше, radix по умолчанию 10
assert.equal(dec.radix, 10)
assert.equal(formatValue(dec, 12, 'ru').text, '12')
assert.deepEqual(validateValue(dec, 13), { code: 'invalid-digit', params: { position: 0, digit: 3 } })
assert.equal(parseInput(dec, '0x11').ok, false)

// Описан только разряд единиц — это обычный список: подпись вместо цифры, редактирование списком
const single: DigitsParameter = { ...dec, digits: [{ position: 0, name: L('u'), values: { '0': L('zero'), '1': L('one') } }] }
assert.equal(asSingleDigitEnum(single)?.valueType, 'enum')
assert.equal(formatValue(single, 1, 'ru').text, 'one')
assert.equal(asSingleDigitEnum(dec), null, 'два разряда — окно разрядов')

console.log('digits: ok')
