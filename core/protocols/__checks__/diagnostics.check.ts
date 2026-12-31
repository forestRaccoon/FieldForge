// Самопроверка счётчиков обмена: npx tsx core/protocols/__checks__/diagnostics.check.ts
import assert from 'node:assert/strict'
import { LinkStats, RECENT_WINDOW } from '../diagnostics'
import { ProtocolError, timeoutError } from '../errors'
import type { ModbusChannel } from '../modbus/channel'
import { ModbusMaster } from '../modbus/master'

async function main() {
    // Мастер: таймаут → повтор с ответом; исключение устройства; испорченный кадр без повторов
    const stats = new LinkStats()
    const replies: Array<Uint8Array | Error> = [
        timeoutError(100),
        Uint8Array.from([0x03, 0x02, 0x00, 0x2a]),
        Uint8Array.from([0x83, 0x02]),
        new ProtocolError('frame', 'CRC не сошлась'),
    ]
    const channel = {
        async ready() {},
        async transact() {
            const next = replies.shift()
            if (!next) throw new Error('лишний запрос')
            if (next instanceof Error) throw next
            return next
        },
    } as unknown as ModbusChannel
    const master = new ModbusMaster(channel, { timeout: 100, retries: 1 }, stats, (unit) => `u${unit}`)

    assert.deepEqual(await master.run({ priority: 'user' }, (s) => s.readRegisters(5, 'holding', 0, 1)), [42])
    await assert.rejects(master.run({ priority: 'user' }, (s) => s.readRegisters(5, 'holding', 0, 1)), /Устройство ответило ошибкой/)
    // Кадр испорчен, повтор есть, но ответов больше нет → один кадр + лишний запрос (link)
    await assert.rejects(master.run({ priority: 'user' }, (s) => s.readRegisters(5, 'holding', 0, 1)))

    const u5 = stats.get('u5')
    assert.ok(u5)
    assert.equal(u5.requests, 5)
    assert.equal(u5.retries, 2)
    assert.equal(u5.ok, 1)
    assert.equal(u5.timeouts, 1)
    assert.equal(u5.exceptions, 1)
    assert.equal(u5.frame, 1)
    assert.equal(u5.link, 1)
    assert.match(u5.lastError ?? '', /лишний запрос/)
    // Ответили 2 попытки из 5: ok и исключение
    assert.deepEqual(u5.recent, { total: 5, failed: 3 })
    assert.equal(stats.get('u6'), null)

    // Окно последних попыток не растёт дальше RECENT_WINDOW; сброс обнуляет всё
    const w = new LinkStats()
    for (let i = 0; i < RECENT_WINDOW; i++) w.record('k', 'timeout', 100, false)
    for (let i = 0; i < 10; i++) w.record('k', 'ok', 20, false)
    assert.deepEqual(w.get('k')?.recent, { total: RECENT_WINDOW, failed: RECENT_WINDOW - 10 })
    assert.equal(w.get('k')?.avgMs, 20)
    const before = w.version
    w.reset()
    assert.equal(w.get('k'), null)
    assert.ok(w.version > before)

    console.log('diagnostics: ok')
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
