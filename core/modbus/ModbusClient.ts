import { ITransport } from '@core/transport'
import {
    FC,
    ModbusExceptionError,
    ModbusTimeoutError,
    DEVICE_ID_OBJECTS,
    type DeviceIdentification,
} from './types'
import { crc16Bytes, verifyCrc16 } from './crc16'
import { createLogger } from '@core/utils/logger'

const log = createLogger('ModbusClient')

// =============================================================================
// ТИПЫ
// =============================================================================

export type ModbusProtocol = 'rtu' | 'tcp'

export interface ModbusClientOptions {
    /** Slave ID (RTU) или Unit ID (TCP). */
    slaveId: number
    /** Таймаут ожидания ответа, мс. */
    timeout: number
    /** Количество повторов при таймауте. */
    retries: number
    /** Протокол: rtu (CRC16) или tcp (MBAP). */
    protocol: ModbusProtocol
}

// =============================================================================
// КЛИЕНТ
// =============================================================================

export class ModbusClient {
    private readonly transport: ITransport
    private readonly options: ModbusClientOptions

    /** Transaction ID для TCP (инкрементируется на каждый запрос). */
    private transactionId = 0

    /** Цепочка промисов — сериализует запросы. */
    private queue: Promise<unknown> = Promise.resolve()

    constructor(transport: ITransport, options: ModbusClientOptions) {
        this.transport = transport
        this.options = options
    }

    // ===========================================================================
    // ПУБЛИЧНЫЕ МЕТОДЫ
    // ===========================================================================

    /**
     * FC 0x03: читает N holding-регистров, начиная с адреса `address`.
     * Возвращает массив 16-битных значений.
     */
    async readHoldingRegisters(address: number, count: number): Promise<number[]> {
        return this.enqueue(async () => {
            if (count < 1 || count > 125) {
                throw new Error(
                    `Некорректное количество регистров: ${count} (допустимо 1–125)`
                )
            }

            const pdu = Buffer.alloc(5)
            pdu.writeUInt8(FC.READ_HOLDING_REGISTERS, 0)
            pdu.writeUInt16BE(address, 1)
            pdu.writeUInt16BE(count, 3)

            const responsePdu = await this.sendRequest(pdu)

            // Ответ: [FC][byteCount][data...]
            const byteCount = responsePdu.readUInt8(1)

            // Проверки:
            // 1. byteCount должен быть чётным (регистры — по 2 байта)
            // 2. byteCount не должен превышать допустимый максимум (125 регистров = 250 байт)
            // 3. Данные в PDU должны соответствовать заявленному byteCount
            //
            // НЕ требуем точного совпадения byteCount с count * 2 — некоторые
            // устройства и эмуляторы возвращают больше регистров, чем запрошено.
            if (byteCount % 2 !== 0) {
                throw new Error(
                    `Некорректный byteCount в ответе: ${byteCount} (должен быть чётным)`
                )
            }
            if (byteCount > 250) {
                throw new Error(
                    `Некорректный byteCount в ответе: ${byteCount} (максимум 250)`
                )
            }
            if (responsePdu.length < 2 + byteCount) {
                throw new Error(
                    `Короткий ответ: заявлено ${byteCount} байт, а в PDU только ${responsePdu.length - 2}`
                )
            }

            // Читаем столько регистров, сколько реально пришло
            const actualCount = byteCount / 2
            const values: number[] = []
            for (let i = 0; i < actualCount; i++) {
                values.push(responsePdu.readUInt16BE(2 + i * 2))
            }

            // Если устройство вернуло больше, чем запрошено — обрезаем до count.
            // Это правильно: вызывающий код ожидает ровно count значений.
            if (values.length > count) {
                return values.slice(0, count)
            }

            // Если вернуло меньше — это тоже ошибка, устройство ответило не полностью
            if (values.length < count) {
                throw new Error(
                    `Устройство вернуло ${values.length} регистров, ожидалось ${count}`
                )
            }

            return values
        })
    }

    /**
     * FC 0x06: записывает одно 16-битное значение в holding-регистр.
     */
    async writeSingleRegister(address: number, value: number): Promise<void> {
        return this.enqueue(async () => {
            const pdu = Buffer.alloc(5)
            pdu.writeUInt8(FC.WRITE_SINGLE_REGISTER, 0)
            pdu.writeUInt16BE(address, 1)
            pdu.writeUInt16BE(value & 0xffff, 3)

            const responsePdu = await this.sendRequest(pdu)

            // Ответ эхо-повторяет запрос: [FC][address][value]
            // Проверяем, что адрес и значение совпадают
            const respAddress = responsePdu.readUInt16BE(1)
            const respValue = responsePdu.readUInt16BE(3)

            if (respAddress !== address || respValue !== (value & 0xffff)) {
                throw new Error(
                    `Несовпадение эхо-ответа: отправлено (${address}, ${value}), получено (${respAddress}, ${respValue})`
                )
            }
        })
    }

    /**
     * FC 0x2B / MEI 0x0E: чтение идентификации устройства.
     * Возвращает набор строковых полей, которые вернуло устройство.
     */
    async readDeviceIdentification(): Promise<DeviceIdentification> {
        return this.enqueue(async () => {
            const pdu = Buffer.alloc(3)
            pdu.writeUInt8(FC.READ_DEVICE_IDENTIFICATION, 0)
            pdu.writeUInt8(0x0e, 1)   // MEI type: Read Device Identification
            pdu.writeUInt8(0x00, 2)   // Read Device ID code: basic (stream)
            // Read Device ID code 0x01 — basic, 0x02 — regular, 0x03 — extended
            // Object ID 0x00 — начинаем с первого объекта

            const responsePdu = await this.sendRequest(pdu)

            // Формат ответа:
            // [FC=0x2B][MEI=0x0E][ReadDevIdCode][ConformityLevel][MoreFollows][NextObjectId][NumberOfObjects]
            // затем для каждого объекта: [ObjectId][Length][Value...]
            if (responsePdu.readUInt8(0) !== FC.READ_DEVICE_IDENTIFICATION) {
                throw new Error('Неверный FC в ответе на Read Device Identification')
            }
            if (responsePdu.readUInt8(1) !== 0x0e) {
                throw new Error('Неверный MEI type в ответе')
            }

            const numberOfObjects = responsePdu.readUInt8(6)
            const result: DeviceIdentification = {}

            let offset = 7
            for (let i = 0; i < numberOfObjects; i++) {
                const objectId = responsePdu.readUInt8(offset)
                const length = responsePdu.readUInt8(offset + 1)
                const value = responsePdu.subarray(offset + 2, offset + 2 + length).toString('ascii')

                switch (objectId) {
                    case DEVICE_ID_OBJECTS.VENDOR_NAME:
                        result.vendorName = value
                        break
                    case DEVICE_ID_OBJECTS.PRODUCT_CODE:
                        result.productCode = value
                        break
                    case DEVICE_ID_OBJECTS.MAJOR_MINOR_REVISION:
                        result.majorMinorRevision = value
                        break
                    case DEVICE_ID_OBJECTS.VENDOR_URL:
                        result.vendorUrl = value
                        break
                    case DEVICE_ID_OBJECTS.PRODUCT_NAME:
                        result.productName = value
                        break
                    case DEVICE_ID_OBJECTS.MODEL_NAME:
                        result.modelName = value
                        break
                    case DEVICE_ID_OBJECTS.USER_APPLICATION_NAME:
                        result.userApplicationName = value
                        break
                }

                offset += 2 + length
            }

            return result
        })
    }

    // ===========================================================================
    // ОЧЕРЕДЬ
    // ===========================================================================

    /**
     * Сериализует запросы: следующий начнётся только после завершения предыдущего.
     * Это критично для RTU (одна шина) и полезно для TCP (некоторые шлюзы
     * не любят параллельные запросы).
     */
    private enqueue<T>(fn: () => Promise<T>): Promise<T> {
        const result = this.queue.then(fn, fn)
        // Не даём ошибке одного запроса сломать всю цепочку
        this.queue = result.catch(() => undefined)
        return result
    }

    // ===========================================================================
    // ОТПРАВКА ЗАПРОСА С RETRY
    // ===========================================================================

    /**
     * Отправляет PDU, ждёт ответ, обрабатывает ошибки.
     * Повторяет запрос при таймауте до `retries` раз.
     */
    private async sendRequest(pdu: Buffer): Promise<Buffer> {
        let lastError: Error | null = null

        for (let attempt = 0; attempt <= this.options.retries; attempt++) {
            try {
                return await this.sendRequestOnce(pdu)
            } catch (e) {
                lastError = e as Error

                // Exception от устройства — не повторяем (устройство чётко ответило)
                if (e instanceof ModbusExceptionError) {
                    throw e
                }

                // Таймаут — повторяем
                if (e instanceof ModbusTimeoutError && attempt < this.options.retries) {
                    log.warn(`Повтор запроса (попытка ${attempt + 2}/${this.options.retries + 1})`)
                    continue
                }

                // Другие ошибки — не повторяем
                throw e
            }
        }

        throw lastError ?? new Error('Не удалось выполнить запрос')
    }

    private async sendRequestOnce(pdu: Buffer): Promise<Buffer> {
        const frame = this.buildFrame(pdu)

        let response: Buffer
        try {
            response = await this.transport.send(frame, this.options.timeout)
        } catch (e) {
            const msg = (e as Error).message
            if (msg.includes('Таймаут')) {
                throw new ModbusTimeoutError(msg)
            }
            throw e
        }

        const responsePdu = this.parseFrame(response)
        this.checkException(responsePdu)
        return responsePdu
    }

    // ===========================================================================
    // ФОРМИРОВАНИЕ ФРЕЙМА
    // ===========================================================================

    private buildFrame(pdu: Buffer): Buffer {
        if (this.options.protocol === 'rtu') {
            return this.buildRtuFrame(pdu)
        }
        return this.buildTcpFrame(pdu)
    }

    private buildRtuFrame(pdu: Buffer): Buffer {
        const head = Buffer.from([this.options.slaveId])
        const withoutCrc = Buffer.concat([head, pdu])
        const crc = crc16Bytes(withoutCrc)
        return Buffer.concat([withoutCrc, crc])
    }

    private buildTcpFrame(pdu: Buffer): Buffer {
        this.transactionId = (this.transactionId + 1) & 0xffff

        const header = Buffer.alloc(7)
        header.writeUInt16BE(this.transactionId, 0)  // Transaction ID
        header.writeUInt16BE(0x0000, 2)              // Protocol ID (Modbus = 0)
        header.writeUInt16BE(pdu.length + 1, 4)      // Length = UnitID + PDU
        header.writeUInt8(this.options.slaveId, 6)   // Unit ID

        return Buffer.concat([header, pdu])
    }

    // ===========================================================================
    // РАЗБОР ОТВЕТА
    // ===========================================================================

    private parseFrame(response: Buffer): Buffer {
        if (this.options.protocol === 'rtu') {
            return this.parseRtuFrame(response)
        }
        return this.parseTcpFrame(response)
    }

    private parseRtuFrame(response: Buffer): Buffer {
        if (response.length < 5) {
            throw new Error(`Слишком короткий RTU-ответ: ${response.length} байт`)
        }

        if (!verifyCrc16(response)) {
            throw new Error('Несовпадение CRC16 в ответе')
        }

        const slaveId = response.readUInt8(0)
        if (slaveId !== this.options.slaveId) {
            throw new Error(
                `Ответ от другого устройства: ожидался slaveId=${this.options.slaveId}, получен ${slaveId}`
            )
        }

        // Отрезаем slaveId (1 байт) и CRC (2 байта)
        return response.subarray(1, response.length - 2)
    }

    private parseTcpFrame(response: Buffer): Buffer {
        if (response.length < 9) {
            throw new Error(`Слишком короткий TCP-ответ: ${response.length} байт`)
        }

        const respTransactionId = response.readUInt16BE(0)
        if (respTransactionId !== this.transactionId) {
            throw new Error(
                `Несовпадение Transaction ID: ожидался ${this.transactionId}, получен ${respTransactionId}`
            )
        }

        // Protocol ID (2 байта) должен быть 0
        const protocolId = response.readUInt16BE(2)
        if (protocolId !== 0) {
            throw new Error(`Неверный Protocol ID: ${protocolId}`)
        }

        // Length и Unit ID
        const length = response.readUInt16BE(4)
        const unitId = response.readUInt8(6)
        if (unitId !== this.options.slaveId) {
            throw new Error(
                `Ответ от другого устройства: ожидался unitId=${this.options.slaveId}, получен ${unitId}`
            )
        }

        // PDU — всё после MBAP-заголовка (7 байт)
        return response.subarray(7, 7 + length - 1)
    }

    // ===========================================================================
    // ПРОВЕРКА EXCEPTION
    // ===========================================================================

    private checkException(pdu: Buffer): void {
        const fc = pdu.readUInt8(0)

        // Если старший бит FC = 1, это exception response
        if ((fc & 0x80) !== 0) {
            const originalFc = fc & 0x7f
            const exceptionCode = pdu.readUInt8(1)
            throw new ModbusExceptionError(originalFc, exceptionCode)
        }
    }
}