import { createLogger } from '@core/utils/logger'

const log = createLogger('PeriodicLoop')

/** Минимальная пауза между проходами — даёт место другим задачам очереди. */
const MIN_GAP_MS = 50

function delay(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        if (signal.aborted) return resolve()
        const timer = setTimeout(done, ms)
        function done() {
            clearTimeout(timer)
            signal.removeEventListener('abort', done)
            resolve()
        }
        signal.addEventListener('abort', done, { once: true })
    })
}

/** Периодическая задача: период отсчитывается от начала прохода; проходы не накладываются. */
export class PeriodicLoop {
    private controller: AbortController | null = null

    constructor(
        private readonly name: string,
        private readonly task: (signal: AbortSignal) => Promise<void>,
        private readonly intervalMs: () => number
    ) {}

    get running(): boolean {
        return this.controller !== null
    }

    start(): void {
        if (this.controller) return
        const controller = new AbortController()
        this.controller = controller
        void this.run(controller.signal)
    }

    /** Текущий запрос прерывается через signal. */
    stop(): void {
        this.controller?.abort()
        this.controller = null
    }

    restart(): void {
        this.stop()
        this.start()
    }

    private async run(signal: AbortSignal): Promise<void> {
        while (!signal.aborted) {
            const started = Date.now()
            try {
                await this.task(signal)
            } catch (e) {
                if (!signal.aborted) log.warn(`Ошибка цикла ${this.name}: ${(e as Error).message}`)
            }
            if (signal.aborted) break
            await delay(Math.max(MIN_GAP_MS, this.intervalMs() - (Date.now() - started)), signal)
        }
    }
}