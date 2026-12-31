// Самопроверка автоопределения скорости и формата RS-485: npx tsx core/protocols/__checks__/detect.check.ts
import assert from 'node:assert/strict'
import type { SerialFormat } from '@core/models'
import { ProtocolError, timeoutError } from '../errors'
import type { ModbusChannel } from '../modbus/channel'
import { detectRtuFormat } from '../modbus/detect'

/** Устройство с адресом 7 на 19200 8E1: на другом формате — таймаут или испорченный кадр. */
function fakeOpen(log: string[]) {
    return (f: SerialFormat) =>
        ({
            enable() {},
            async ready() {},
            async dispose() {
                log.push('closed')
            },
            async transact(unit: number) {
                log.push(`${f.baudRate}${f.parity[0]}${f.stopBits}/${unit}`)
                if (f.baudRate !== 19200) throw timeoutError(250)
                if (f.parity !== 'even') throw new ProtocolError('frame', 'CRC')
                // Регистра 0 нет — исключение 02: формат всё равно верный
                return unit === 7 ? Uint8Array.from([0x83, 0x02]) : Promise.reject(timeoutError(250))
            },
        }) as unknown as ModbusChannel
}

async function main() {
    const log: string[] = []
    const attempts: number[] = []
    const found = await detectRtuFormat(fakeOpen(log), [1, 7], new AbortController().signal, (a) => attempts.push(a.tried))
    assert.deepEqual(found, { format: { baudRate: 19200, dataBits: 8, parity: 'even', stopBits: 1 }, unit: 7 })
    // 9600 — 4 формата × 2 адреса, 19200 8N1 — 2, 19200 8E1 — адрес 1 мимо, 7 ответил
    assert.equal(attempts.length, 8 + 2 + 2)
    assert.equal(log.filter((l) => l === 'closed').length, 6, 'каждый перебранный формат закрывает порт')

    // Никто не ответил — null; отмена — ошибка aborted
    const none = await detectRtuFormat(fakeOpen([]), [3], new AbortController().signal)
    assert.equal(none, null)
    const ac = new AbortController()
    ac.abort()
    await assert.rejects(detectRtuFormat(fakeOpen([]), [7], ac.signal), /отменён/)

    // Порт не открывается — сразу ошибка, без перебора 32 форматов
    let opened = 0
    const broken = () =>
        ({
            enable() {},
            async dispose() {},
            async ready() {
                opened++
                throw new ProtocolError('link', 'Нет доступа к COM5')
            },
            async transact() {
                opened++
                throw new ProtocolError('link', 'Нет доступа к COM5')
            },
        }) as unknown as ModbusChannel
    await assert.rejects(detectRtuFormat(broken, [1], new AbortController().signal), /COM5/)
    assert.equal(opened, 1)
    console.log('detect: ok')
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
