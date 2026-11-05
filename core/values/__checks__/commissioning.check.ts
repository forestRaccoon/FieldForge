// Самопроверка проверок шильдика в мастере быстрого запуска: npx tsx core/values/__checks__/commissioning.check.ts
import assert from 'node:assert/strict'
import { checkMotorData, powerToKw, rampTimes } from '@core/values'

const codes = (v: Parameters<typeof checkMotorData>[0]) => checkMotorData(v).map((w) => w.code)

// 4 кВт, 400 В, 8,2 А, cos φ 0,82, 50 Гц, 1450 об/мин — данные шильдика согласованы
const nameplate = {
    'motor.ratedPower': 4,
    'motor.ratedVoltage': 400,
    'motor.ratedCurrent': 8.2,
    'motor.cosPhi': 0.82,
    'motor.ratedFrequency': 50,
    'motor.ratedSpeed': 1450,
} as const
assert.deepEqual(codes(nameplate), [])

// Ток указан для 230 В (треугольник) при напряжении 400 В — мощность не сходится
assert.deepEqual(codes({ ...nameplate, 'motor.ratedCurrent': 8.2 * Math.sqrt(3) }), ['powerLow'])
// Мощность больше электрической
assert.deepEqual(codes({ ...nameplate, 'motor.ratedPower': 7.5 }), ['powerHigh'])
// Без cos φ — сравнение с √3·U·I, согласованные данные проходят
const { 'motor.cosPhi': _cos, ...noCos } = nameplate
assert.deepEqual(codes(noCos), [])

// Синхронная скорость вместо номинальной; скорость не для этой частоты
assert.deepEqual(codes({ ...nameplate, 'motor.ratedSpeed': 1500 }), ['syncSpeed'])
assert.deepEqual(codes({ ...nameplate, 'motor.ratedSpeed': 1200 }), ['slip'])
assert.deepEqual(codes({ ...nameplate, 'motor.ratedFrequency': 60, 'motor.ratedSpeed': 1750 }), [])

// Ток двигателя больше номинала ПЧ; без номинала ПЧ — не проверяется
assert.deepEqual(codes({ ...nameplate, 'drive.ratedCurrent': 5.5 }), ['driveCurrent'])
assert.deepEqual(codes({ 'motor.ratedCurrent': 100 }), [])

assert.equal(powerToKw(4000, 'W'), 4)
assert.equal(powerToKw(4, 'кВт'), 4)
assert.equal(powerToKw(4, '%'), null)

// Время в параметре — до 50 Гц: до 40 Гц разгон 8 с из 10; без базовой частоты — как есть
assert.deepEqual(rampTimes({ top: 40, base: 50, accel: 10, decel: 20 }), { up: 8, down: 16 })
assert.deepEqual(rampTimes({ top: 40, base: 0, accel: 10, decel: 20 }), { up: 10, down: 20 })

console.log('commissioning: ok')
