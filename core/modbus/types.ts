// =============================================================================
// FUNCTION CODES
// =============================================================================

export const FC = {
    READ_HOLDING_REGISTERS: 0x03,
    WRITE_SINGLE_REGISTER: 0x06,
    WRITE_MULTIPLE_REGISTERS: 0x10,
    READ_DEVICE_IDENTIFICATION: 0x2b,
} as const

// =============================================================================
// EXCEPTION CODES
// =============================================================================

/**
 * Коды исключений Modbus. Устройство возвращает их в ответе, когда
 * запрос не может быть обработан (например, неверный адрес регистра).
 */
export const EXCEPTION_CODES: Record<number, string> = {
    0x01: 'Illegal function',
    0x02: 'Illegal data address',
    0x03: 'Illegal data value',
    0x04: 'Slave device failure',
    0x05: 'Acknowledge',
    0x06: 'Slave device busy',
    0x08: 'Memory parity error',
    0x0a: 'Gateway path unavailable',
    0x0b: 'Gateway target device failed to respond',
}

// =============================================================================
// ОШИБКИ
// =============================================================================

/**
 * Ошибка Modbus. Возникает, когда устройство ответило exception-кодом.
 */
export class ModbusExceptionError extends Error {
    readonly code: number
    readonly functionCode: number

    constructor(functionCode: number, code: number) {
        const description = EXCEPTION_CODES[code] ?? `Unknown exception 0x${code.toString(16)}`
        super(`Modbus exception: ${description} (code 0x${code.toString(16)}, FC 0x${functionCode.toString(16)})`)
        this.name = 'ModbusExceptionError'
        this.code = code
        this.functionCode = functionCode
    }
}

/**
 * Ошибка таймаута ответа. Отдельный класс, чтобы можно было отличить
 * "устройство не ответило" от "устройство ответило ошибкой".
 */
export class ModbusTimeoutError extends Error {
    constructor(message = 'Таймаут ожидания ответа') {
        super(message)
        this.name = 'ModbusTimeoutError'
    }
}

// =============================================================================
// READ DEVICE IDENTIFICATION
// =============================================================================

export interface DeviceIdentification {
    vendorName?: string
    productCode?: string
    majorMinorRevision?: string
    vendorUrl?: string
    productName?: string
    modelName?: string
    userApplicationName?: string
}

/**
 * Object IDs для Read Device Identification (FC 0x2B, MEI 0x0E).
 */
export const DEVICE_ID_OBJECTS = {
    VENDOR_NAME: 0x00,
    PRODUCT_CODE: 0x01,
    MAJOR_MINOR_REVISION: 0x02,
    VENDOR_URL: 0x03,
    PRODUCT_NAME: 0x04,
    MODEL_NAME: 0x05,
    USER_APPLICATION_NAME: 0x06,
} as const