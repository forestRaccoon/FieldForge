// Самопроверка порядка: npx tsx lib/stores/__checks__/snapshot-order.check.ts
// Повторное открытие проекта: события потока пришли раньше ответа на открытие — старый снимок не затирает их.
import assert from 'node:assert/strict'
import type { RuntimeSnapshot } from '@core/runtime/types'
import { countParkedUnwritten, countUnwritten, useProjectStore } from '@lib/stores/project.store'

const PID = '11111111-1111-4111-8111-111111111111'
const DEV = '22222222-2222-4222-8222-222222222222'
const now = '2026-10-15T00:00:00.000Z'
const project = {
    formatVersion: '3.0',
    meta: { projectId: PID, name: 'p', createdAt: now, modifiedAt: now, autosave: true },
    environments: [],
    devices: [],
    canvas: { host: { x: 0, y: 0 }, wires: [], notes: [] },
} as unknown as RuntimeSnapshot['project']
const state = (link: 'unknown' | 'online') => ({
    link,
    run: 'unknown' as const,
    fault: false,
    writing: null,
    lastWrite: null,
    hasStatus: false,
    profileState: 'ok' as const,
    lastError: null,
    lastSeenAt: null,
})
const snapshot = (seq: number, link: 'unknown' | 'online'): RuntimeSnapshot => ({
    project,
    fileName: 'p',
    dirty: false,
    profiles: {},
    missingProfiles: [],
    diagnostics: {},
    connections: {},
    devices: { [DEV]: state(link) },
    values: {},
    watch: null,
    pendingLinkPatch: null,
    simulation: null,
    history: { undo: 0, redo: 0 },
    seq,
})

const store = useProjectStore.getState()
store.beginLoad(PID)
store.applyEvent({ type: 'snapshot', snapshot: snapshot(50, 'unknown') }) // снимок при подписке на поток
store.applyEvent({ type: 'device', deviceId: DEV, state: state('online'), seq: 53 }) // опрос успел ответить
store.applySnapshot(snapshot(52, 'unknown')) // запоздавший ответ на открытие
assert.equal(useProjectStore.getState().devices[DEV].link, 'online', 'устаревший снимок не должен затирать событие')

store.applySnapshot(snapshot(60, 'unknown')) // свежий снимок применяется
assert.equal(useProjectStore.getState().devices[DEV].link, 'unknown')

// Перезапуск сервера: номера с нуля, снимок потока задаёт новый отсчёт
store.applyEvent({ type: 'snapshot', snapshot: snapshot(0, 'unknown') })
store.applyEvent({ type: 'device', deviceId: DEV, state: state('online'), seq: 1 })
assert.equal(useProjectStore.getState().seq, 1)

// Имитация: правки на момент включения запоминаются один раз и переживают переход в другой проект и обратно
const OTHER = '33333333-3333-4333-8333-333333333333'
const withDevice = { ...project, devices: [{ id: DEV, values: {} }] } as unknown as RuntimeSnapshot['project']
const simulated = (seq: number, on: boolean): RuntimeSnapshot => ({
    ...snapshot(seq, 'unknown'),
    project: withDevice,
    simulation: on ? { written: { [DEV]: { a: 2 } } } : null,
})
store.applySnapshot(simulated(70, false))
store.setEdits({ [DEV]: { a: 1 } })
store.applySnapshot(simulated(71, true))
store.setEdits({ [DEV]: { b: 5 } })
store.beginLoad(OTHER)
assert.equal(countParkedUnwritten(PID), 2, 'правка и записанное только в имитатор')
store.beginLoad(PID)
store.applySnapshot(simulated(72, true))
assert.deepEqual(useProjectStore.getState().editsBefore, { [DEV]: { a: 1 } })
assert.deepEqual(useProjectStore.getState().edits, { [DEV]: { b: 5 } })
store.applySnapshot(simulated(73, false))
assert.equal(useProjectStore.getState().editsBefore, null)
assert.equal(countUnwritten(useProjectStore.getState()), 1)

console.log('snapshot order: ok')
