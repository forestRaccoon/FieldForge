// Самопроверка: какие устройства линии уже переведены на новые параметры шины.
// npx tsx core/runtime/__checks__/link-patch.check.ts
import assert from 'node:assert/strict'
import { mergePendingLinkPatch } from '@core/runtime/types'

const LINE = 'line-1'
let p = mergePendingLinkPatch(null, LINE, { baudRate: 38400 }, 'A')
assert.deepEqual(p.deviceIds, ['A'])

// Та же скорость во второе устройство — оба считаются переведёнными; повтор не дублирует
p = mergePendingLinkPatch(p, LINE, { baudRate: 38400 }, 'B')
p = mergePendingLinkPatch(p, LINE, { baudRate: 38400 }, 'A')
assert.deepEqual(p.deviceIds, ['A', 'B'])

// Другая скорость — прежние записи не в счёт
p = mergePendingLinkPatch(p, LINE, { baudRate: 57600 }, 'C')
assert.deepEqual(p, { environmentId: LINE, patch: { baudRate: 57600 }, deviceIds: ['C'] })

// Другая линия — свой отсчёт
p = mergePendingLinkPatch(p, 'line-2', { baudRate: 57600 }, 'D')
assert.deepEqual(p.deviceIds, ['D'])

// Устройство не ответило (перешло на новые настройки сразу) — отметка сохраняется при добавлении других устройств
p = mergePendingLinkPatch(null, LINE, { baudRate: 19200, parity: 'even' }, 'A', true)
assert.equal(p.unconfirmed, true)
p = mergePendingLinkPatch(p, LINE, { baudRate: 19200, parity: 'even' }, 'B')
assert.deepEqual(p, { environmentId: LINE, patch: { baudRate: 19200, parity: 'even' }, deviceIds: ['A', 'B'], unconfirmed: true })

console.log('link patch: ok')
