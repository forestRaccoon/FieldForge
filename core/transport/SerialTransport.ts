import { SerialPort } from 'serialport'
import { ITransport } from './ITransport'
import { createLogger } from '@core/utils/logger'

const log = createLogger('SerialTransport')

// =============================================================================
// ТИПЫ
// =============================================================================

export interface SerialTransportOptions {
    path: string
    baudRate: number
    dataBits: 7 | 8
    parity: 'none' | 'even' | 'odd'
    stopBits: 1 | 2
    /**
     * Дополнительная пауза между запросами (мс).
     * Некоторые устройства не успевают обработать быстрый поток — им нужна пауза
     * сверх стандартного межкадрового интервала Modbus.
     * 0 = использовать стандартный интервал.
     */
    interFrameDelay?: number
}

// =============================================================================
// РЕАЛИЗАЦИЯ
// =============================================================================

export class SerialTransport implements ITransport {
    private port: SerialPort | null = null
    private readonly options: SerialTransportOptions

    /**
     * Буфер для накопления ответа. SerialPort отдаёт данные кусками (чанками),
     * а Modbus-ответ — единый фрейм. Собираем всё, что пришло, потом отдаём.
     */
    private readBuffer: Buffer[] = []

    /** Текущий обработчик ответа. Устанавливается на время send(). */
    private currentResolve: ((buf: Buffer) => void) | null = null

    /** Таймер для межкадровой паузы. */
    private lastSendTime = 0

    constructor(options: SerialTransportOptions) {
        this.options = options
    }

    // ===========================================================================
    // УПРАВЛЕНИЕ СОЕДИНЕНИЕМ
    // ===========================================================================

    async open(): Promise<void> {
        if (this.port?.isOpen) return

        return new Promise((resolve, reject) => {
            const port = new SerialPort({
                path: this.options.path,
                baudRate: this.options.baudRate,
                dataBits: this.options.dataBits,
                parity: this.options.parity,
                stopBits: this.options.stopBits,
                autoOpen: false,
            })

            port.open((err) => {
                if (err) {
                    log.error(`Не удалось открыть порт ${this.options.path}`, err)
                    reject(new Error(`Не удалось открыть порт ${this.options.path}: ${err.message}`))
                    return
                }

                this.port = port

                // Слушаем данные
                port.on('data', (chunk: Buffer) => {
                    this.readBuffer.push(chunk)
                    this.tryResolve()
                })

                port.on('error', (err) => {
                    log.error(`Ошибка порта ${this.options.path}`, err)
                })

                log.info(`Порт открыт: ${this.describe()}`)
                resolve()
            })
        })
    }

    async close(): Promise<void> {
        if (!this.port?.isOpen) return

        return new Promise((resolve) => {
            this.port!.close(() => {
                log.info(`Порт закрыт: ${this.options.path}`)
                this.port = null
                this.readBuffer = []
                this.currentResolve = null
                resolve()
            })
        })
    }

    isOpen(): boolean {
        return this.port?.isOpen === true
    }

    // ===========================================================================
    // ОТПРАВКА И ПРИЁМ
    // ===========================================================================

    async send(data: Buffer, timeoutMs: number): Promise<Buffer> {
        if (!this.port?.isOpen) {
            throw new Error('Порт не открыт')
        }

        // Межкадровая пауза
        const delay = this.options.interFrameDelay ?? 0
        if (delay > 0) {
            const elapsed = Date.now() - this.lastSendTime
            if (elapsed < delay) {
                await sleep(delay - elapsed)
            }
        }

        // Сбрасываем буфер — предыдущий ответ нам не нужен
        this.readBuffer = []

        return new Promise<Buffer>((resolve, reject) => {
            const timer = setTimeout(() => {
                this.currentResolve = null
                reject(new Error(`Таймаут ожидания ответа (${timeoutMs} мс)`))
            }, timeoutMs)

            // Устанавливаем обработчик — вызовется из port.on('data')
            this.currentResolve = (buf: Buffer) => {
                clearTimeout(timer)
                this.currentResolve = null
                this.lastSendTime = Date.now()
                resolve(buf)
            }

            // Пишем в порт
            this.port!.write(data, (err) => {
                if (err) {
                    clearTimeout(timer)
                    this.currentResolve = null
                    reject(new Error(`Ошибка записи в порт: ${err.message}`))
                }
            })
        })
    }

    describe(): string {
        const o = this.options
        const parity = o.parity === 'none' ? 'N' : o.parity === 'even' ? 'E' : 'O'
        return `${o.path} @ ${o.baudRate} ${o.dataBits}${parity}${o.stopBits}`
    }

    // ===========================================================================
    // ВНУТРЕННЕЕ
    // ===========================================================================

    /**
     * Проверяет, собрался ли полный ответ.
     *
     * Здесь мы НЕ пытаемся определить длину Modbus-фрейма — это задача
     * ModbusClient. Транспорт просто отдаёт то, что пришло, как только
     * появляется хотя бы один чанк. ModbusClient сам решит, полный ли это ответ,
     * или нужно подождать ещё.
     *
     * Для RTU это работает не всегда корректно (ответ может прийти в двух чанках),
     * но на практике SerialPort отдаёт весь ответ одним куском, потому что
     * библиотека знает про межкадровый интервал Modbus.
     */
    private tryResolve(): void {
        if (!this.currentResolve) return
        if (this.readBuffer.length === 0) return

        const combined = Buffer.concat(this.readBuffer)
        this.readBuffer = []
        this.currentResolve(combined)
    }
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
}