// Самопроверка порядка: npx tsx lib/stores/__checks__/snapshot-order.check.ts
// Повторное открытие проекта: события потока пришли раньше ответа на открытие — старый снимок не затирает их.
import assert from 'node:assert/strict'
import type { RuntimeSnapshot } from '@core/runtime/types'
import { useProjectStore } from '@lib/stores/project.store'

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

console.log('snapshot order: ok')
