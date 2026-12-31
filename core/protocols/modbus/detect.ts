import type { SerialFormat } from '@core/models'
import { abortedError, isDeviceExceptionError, isProtocolError } from '../errors'
import type { ModbusChannel } from './channel'
import { ModbusMaster } from './master'

/** Порядок перебора: самые частые на объектах сначала. */
const BAUDS = [9600, 19200, 38400, 115200, 57600, 4800, 2400, 1200]
/** 8N1 и 8N2 устройство обычно не различает: 8N2 — последним, на случай строгого приёмника. */
const FRAMES: Array<Pick<SerialFormat, 'dataBits' | 'parity' | 'stopBits'>> = [
    { dataBits: 8, parity: 'none', stopBits: 1 },
    { dataBits: 8, parity: 'even', stopBits: 1 },
    { dataBits: 8, parity: 'odd', stopBits: 1 },
    { dataBits: 8, parity: 'none', stopBits: 2 },
]

export interface DetectAttempt {
    format: SerialFormat
    unit: number
    tried: number
    total: number
}

export interface DetectResult {
    format: SerialFormat
    unit: number
}

/** Таймаут попытки: запрос и ответ (~16 байт по 11 бит) плюс время на ответ устройства. */
function probeTimeout(baudRate: number): number {
    return Math.max(250, Math.ceil((16 * 11 * 1000) / baudRate) + 150)
}

/**
 * Скорость и формат линии RS-485 перебором: каждому адресу из units — чтение регистра 0.
 * Любой целый ответ, даже исключение («нет такого регистра»), значит, что скорость и формат верные.
 * open — канал под формат (порт открывается при первом запросе и закрывается после формата).
 * Порт не открылся — ошибка сразу: перебирать дальше бессмысленно.
 */
export async function detectRtuFormat(
    open: (format: SerialFormat) => ModbusChannel,
    units: number[],
    signal: AbortSignal,
    onAttempt?: (attempt: DetectAttempt) => void
): Promise<DetectResult | null> {
    const formats: SerialFormat[] = BAUDS.flatMap((baudRate) => FRAMES.map((frame) => ({ baudRate, ...frame })))
    const total = formats.length * units.length
    let tried = 0
    for (const format of formats) {
        const channel = open(format)
        channel.enable()
        try {
            const master = new ModbusMaster(channel, { timeout: probeTimeout(format.baudRate), retries: 0 })
            for (const unit of units) {
                if (signal.aborted) throw abortedError()
                onAttempt?.({ format, unit, tried: ++tried, total })
                try {
                    await master.run({ priority: 'user', signal }, (s) => s.readRegisters(unit, 'holding', 0, 1))
                    return { format, unit }
                } catch (e) {
                    if (isDeviceExceptionError(e)) return { format, unit }
                    if (isProtocolError(e, 'link') || isProtocolError(e, 'aborted') || isProtocolError(e, 'closed')) throw e
                    // timeout, frame — формат не тот
                }
            }
        } finally {
            await channel.dispose()
        }
    }
    return null
}
