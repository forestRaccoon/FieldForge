import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import { RtuScanner, TcpScanner, type ScannedDevice } from '@core/scanner'
import { createLogger } from '@core/utils/logger'

const log = createLogger('ScanRegistry')

// =============================================================================
// ТИПЫ
// =============================================================================

export interface ScanEvent {
    type: 'progress' | 'found' | 'done' | 'error' | 'cancelled'
    data: unknown
}

interface ActiveScan {
    id: string
    emitter: EventEmitter
    cancel: () => void
    startedAt: number
    finished: boolean
    result: ScannedDevice[] | null
}

// =============================================================================
// РЕЕСТР
// =============================================================================

class ScanRegistryImpl {
    private scans: Map<string, ActiveScan> = new Map()

    /**
     * Запускает новое сканирование RTU.
     * Возвращает ID скана для подписки на прогресс.
     */
    startRtu(params: {
        transport: import('@core/transport').ITransport
        slaveIdRange?: [number, number]
        timeout?: number
    }): string {
        const id = randomUUID()
        const emitter = new EventEmitter()
        const scanner = new RtuScanner(params.transport, {
            slaveIdRange: params.slaveIdRange,
            timeout: params.timeout,
            protocol: 'rtu',
        })

        const scan: ActiveScan = {
            id,
            emitter,
            cancel: () => scanner.cancel(),
            startedAt: Date.now(),
            finished: false,
            result: null,
        }

        this.scans.set(id, scan)

        // Запускаем сканирование асинхронно
        void scanner
            .scan({
                onProgress: (progress) => {
                    emitter.emit('event', { type: 'progress', data: progress })
                },
                onFound: (device) => {
                    emitter.emit('event', { type: 'found', data: device })
                },
            })
            .then((devices) => {
                scan.finished = true
                scan.result = devices as ScannedDevice[]
                emitter.emit('event', { type: 'done', data: { devices } })
                // Даём время подписчикам получить событие
                setTimeout(() => this.scans.delete(id), 60_000)
            })
            .catch((e) => {
                scan.finished = true
                log.error(`Ошибка сканирования ${id}: ${(e as Error).message}`)
                emitter.emit('event', {
                    type: 'error',
                    data: { message: (e as Error).message },
                })
                setTimeout(() => this.scans.delete(id), 60_000)
            })

        log.info(`Запущен RTU-скан: ${id}`)
        return id
    }

    /**
     * Запускает сканирование TCP.
     */
    startTcp(params: {
        network: string
        port?: number
        unitId?: number
        timeout?: number
        concurrency?: number
    }): string {
        const id = randomUUID()
        const emitter = new EventEmitter()
        const scanner = new TcpScanner(params)

        const scan: ActiveScan = {
            id,
            emitter,
            cancel: () => scanner.cancel(),
            startedAt: Date.now(),
            finished: false,
            result: null,
        }

        this.scans.set(id, scan)

        void scanner
            .scan({
                onProgress: (progress) => {
                    emitter.emit('event', { type: 'progress', data: progress })
                },
                onFound: (device) => {
                    emitter.emit('event', { type: 'found', data: device })
                },
            })
            .then((devices) => {
                scan.finished = true
                scan.result = devices as unknown as ScannedDevice[]
                emitter.emit('event', { type: 'done', data: { devices } })
                setTimeout(() => this.scans.delete(id), 60_000)
            })
            .catch((e) => {
                scan.finished = true
                log.error(`Ошибка сканирования ${id}: ${(e as Error).message}`)
                emitter.emit('event', {
                    type: 'error',
                    data: { message: (e as Error).message },
                })
                setTimeout(() => this.scans.delete(id), 60_000)
            })

        log.info(`Запущен TCP-скан: ${id}`)
        return id
    }

    /**
     * Возвращает скан по ID.
     */
    get(id: string): ActiveScan | null {
        return this.scans.get(id) ?? null
    }

    /**
     * Отменяет скан.
     */
    cancel(id: string): boolean {
        const scan = this.scans.get(id)
        if (!scan || scan.finished) return false

        scan.cancel()
        scan.emitter.emit('event', { type: 'cancelled', data: {} })
        log.info(`Скан отменён: ${id}`)
        return true
    }

    /**
     * Подписка на события скана. Возвращает функцию отписки.
     */
    subscribe(id: string, listener: (event: ScanEvent) => void): () => void {
        const scan = this.scans.get(id)
        if (!scan) {
            throw new Error(`Скан не найден: ${id}`)
        }

        scan.emitter.on('event', listener)
        return () => {
            scan.emitter.off('event', listener)
        }
    }
}

// =============================================================================
// СИНГЛТОН
// =============================================================================

const globalForScan = globalThis as unknown as {
    __scanRegistry?: ScanRegistryImpl
}

export const scanRegistry: ScanRegistryImpl =
    globalForScan.__scanRegistry ?? new ScanRegistryImpl()

if (process.env.NODE_ENV !== 'production') {
    globalForScan.__scanRegistry = scanRegistry
}