import { MODBUS_MAX_ADDRESS, MODBUS_MAX_READ_BITS, MODBUS_MAX_READ_REGISTERS, isBitArea, type ModbusArea } from '@core/models'
import { createLogger } from '@core/utils/logger'
import { measured, type LinkStats } from '../diagnostics'
import { ProtocolError, abortedError, closedError, isProtocolError } from '../errors'
import { RequestQueue } from '../queue'
import type { RequestOptions } from '../types'
import type { ModbusChannel } from './channel'
import { READ_FC } from './constants'
import {
    checkEcho,
    checkResponse,
    parseBitsResponse,
    parseDeviceIdResponse,
    parseRegistersResponse,
    readDeviceIdRequest,
    readRequest,
    writeCoilRequest,
    writeRegisterRequest,
    writeRegistersRequest,
} from './pdu'

const log = createLogger('ModbusMaster')

/** Предел спецификации для 0x10. */
const MODBUS_MAX_WRITE_REGISTERS = 123

export interface ModbusMasterOptions {
    timeout: number
    retries: number
}

/** Операции внутри одной задачи очереди: выполняются подряд, другие запросы между ними не вклиниваются. */
export interface ModbusSession {
    readBits(unit: number, area: ModbusArea, start: number, count: number): Promise<number[]>
    readRegisters(unit: number, area: ModbusArea, start: number, count: number): Promise<number[]>
    writeCoil(unit: number, address: number, on: boolean): Promise<void>
    writeRegister(unit: number, address: number, value: number): Promise<void>
    /** 0x10: значение из нескольких регистров записывается целиком, без промежуточного состояния. */
    writeRegisters(unit: number, address: number, values: number[]): Promise<void>
    /** Object ID → строка; дочитывает, пока устройство отвечает MoreFollows. */
    readDeviceIdentification(unit: number): Promise<Map<number, string>>
}

/** Предел запросов при дочитывании идентификации. */
const MAX_DEVICE_ID_CHUNKS = 8

export class ModbusMaster {
    private readonly queue = new RequestQueue()
    private options: ModbusMasterOptions

    /** stats — счётчики линии; keyOf — ключ устройства в них по адресу на шине. */
    constructor(
        readonly channel: ModbusChannel,
        options: ModbusMasterOptions,
        private readonly stats?: LinkStats,
        private readonly keyOf: (unit: number) => string = String
    ) {
        this.options = { ...options }
    }

    setOptions(options: ModbusMasterOptions): void {
        this.options = { ...options }
    }

    /** Одна задача очереди: все операции fn выполняются подряд. */
    run<T>(options: RequestOptions, fn: (session: ModbusSession) => Promise<T>): Promise<T> {
        return this.queue.enqueue(options.priority, () => fn(this.createSession(options)), options.signal)
    }

    /** Отклоняет ожидающие задачи. Выполняющаяся завершится сама (канал её прервёт при остановке). */
    rejectPending(error: Error = closedError()): void {
        this.queue.rejectAll(error)
    }

    get pendingCount(): number {
        return this.queue.size
    }

    private createSession(options: RequestOptions): ModbusSession {
        const timeout = options.timeout ?? this.options.timeout
        const retries = options.retries ?? this.options.retries
        const signal = options.signal

        const request = async (unit: number, pdu: Uint8Array): Promise<Uint8Array> => {
            for (let attempt = 0; ; attempt++) {
                if (signal?.aborted) throw abortedError()
                try {
                    return await measured(
                        this.stats,
                        this.keyOf(unit),
                        attempt > 0,
                        async () => checkResponse(pdu[0], await this.channel.transact(unit, pdu, timeout)),
                        () => this.channel.ready()
                    )
                } catch (e) {
                    if (isProtocolError(e) && e.retryable && attempt < retries) {
                        log.debug(
                            `Повтор 0x${pdu[0].toString(16)} → ${unit} (${attempt + 2}/${retries + 1}): ${e.message}`
                        )
                        continue
                    }
                    throw e
                }
            }
        }

        return {
            readBits: async (unit, area, start, count) => {
                if (!isBitArea(area)) throw new ProtocolError('unsupported', `Область ${area} читается регистрами`)
                checkRange(start, count, MODBUS_MAX_READ_BITS)
                const response = await request(unit, readRequest(READ_FC[area], start, count))
                return parseBitsResponse(response, count)
            },

            readRegisters: async (unit, area, start, count) => {
                if (isBitArea(area)) throw new ProtocolError('unsupported', `Область ${area} читается битами`)
                checkRange(start, count, MODBUS_MAX_READ_REGISTERS)
                const response = await request(unit, readRequest(READ_FC[area], start, count))
                return parseRegistersResponse(response, count)
            },

            writeCoil: async (unit, address, on) => {
                checkRange(address, 1, 1)
                const pdu = writeCoilRequest(address, on)
                checkEcho(pdu, await request(unit, pdu))
            },

            writeRegister: async (unit, address, value) => {
                checkRange(address, 1, 1)
                const pdu = writeRegisterRequest(address, value)
                checkEcho(pdu, await request(unit, pdu))
            },

            writeRegisters: async (unit, address, values) => {
                checkRange(address, values.length, MODBUS_MAX_WRITE_REGISTERS)
                const pdu = writeRegistersRequest(address, values)
                checkEcho(pdu, await request(unit, pdu))
            },

            readDeviceIdentification: async (unit) => {
                const objects = new Map<number, string>()
                let objectId = 0
                for (let i = 0; i < MAX_DEVICE_ID_CHUNKS; i++) {
                    const chunk = parseDeviceIdResponse(await request(unit, readDeviceIdRequest(objectId)))
                    for (const [id, value] of chunk.objects) objects.set(id, value)
                    // Защита от зацикливания на некорректном NextObjectId
                    if (!chunk.moreFollows || chunk.nextObjectId <= objectId) break
                    objectId = chunk.nextObjectId
                }
                return objects
            },
        }
    }
}

function checkRange(start: number, count: number, max: number): void {
    if (!Number.isInteger(count) || count < 1 || count > max) {
        throw new ProtocolError('unsupported', `Некорректное количество: ${count} (допустимо 1–${max})`)
    }
    if (!Number.isInteger(start) || start < 0 || start + count - 1 > MODBUS_MAX_ADDRESS) {
        throw new ProtocolError('unsupported', 'Диапазон адресов выходит за 0xFFFF')
    }
}