import type { Profile, ProfileStatus } from '@core/models'
import type { DeviceSession } from './DeviceSession'
import { createLogger } from '@core/utils/logger'

const log = createLogger('RunStatusPoller')

// =============================================================================
// КОНСТАНТЫ
// =============================================================================

/** Минимальный допустимый период опроса, мс. */
export const MIN_POLL_INTERVAL_MS = 200

/** Период опроса по умолчанию, мс. */
export const DEFAULT_POLL_INTERVAL_MS = 1000

/** Сколько провалов подряд переводит статус в «неизвестен». */
const FAILURES_TO_UNKNOWN = 2

/** Множитель периода, после которого статус считается устаревшим. */
const STALE_MULTIPLIER = 3

// =============================================================================
// ТИПЫ
// =============================================================================

/**
 * Состояние привода.
 *
 *   running   — работает
 *   stopped   — остановлен
 *   unknown   — не удаётся прочитать, состояние неизвестно
 *   stale     — данные устарели (последнее успешное чтение давно)
 */
export type RunState = 'running' | 'stopped' | 'unknown' | 'stale'

export interface RunStatusSnapshot {
    state: RunState
    /** Время последнего успешного чтения, ISO. null — ещё не читали. */
    lastReadAt: string | null
    /** Количество провалов подряд. */
    consecutiveFailures: number
    /** Последняя ошибка, если была. */
    lastError: string | null
}

export interface RunStatusPollerOptions {
    /** Период опроса, мс. Минимум — MIN_POLL_INTERVAL_MS. */
    intervalMs?: number
}

type Listener = (snapshot: RunStatusSnapshot) => void

// =============================================================================
// КЛАСС
// =============================================================================

export class RunStatusPoller {
    private readonly session: DeviceSession
    private readonly profile: Profile
    private readonly intervalMs: number

    private snapshot: RunStatusSnapshot = {
        state: 'unknown',
        lastReadAt: null,
        consecutiveFailures: 0,
        lastError: null,
    }

    private timer: NodeJS.Timeout | null = null
    private running = false
    private listeners: Set<Listener> = new Set()

    /** Кэшированная конфигурация status. null — если в профиле нет. */
    private readonly statusConfig: ProfileStatus | null

    constructor(
        session: DeviceSession,
        profile: Profile,
        options: RunStatusPollerOptions = {}
    ) {
        this.session = session
        this.profile = profile

        const requested = options.intervalMs ?? DEFAULT_POLL_INTERVAL_MS
        this.intervalMs = Math.max(requested, MIN_POLL_INTERVAL_MS)

        this.statusConfig = profile.status ?? null
    }

    // ===========================================================================
    // УПРАВЛЕНИЕ
    // ===========================================================================

    start(): void {
        if (this.running) return

        if (!this.statusConfig) {
            log.warn(
                `Запуск RunStatusPoller для профиля "${this.profile.code}" без status — опрос невозможен`
            )
            this.updateSnapshot({
                state: 'unknown',
                lastError: 'В профиле не задан status',
            })
            return
        }

        this.running = true
        log.info(
            `Запущен опрос runStatus (интервал ${this.intervalMs} мс, профиль ${this.profile.code}, режим ${this.statusConfig.mode})`
        )

        void this.poll()
    }

    stop(): void {
        if (!this.running) return
        this.running = false

        if (this.timer) {
            clearTimeout(this.timer)
            this.timer = null
        }

        log.info(`Опрос runStatus остановлен (профиль ${this.profile.code})`)
    }

    getSnapshot(): RunStatusSnapshot {
        return { ...this.snapshot }
    }

    subscribe(listener: Listener): () => void {
        this.listeners.add(listener)
        listener(this.getSnapshot())
        return () => {
            this.listeners.delete(listener)
        }
    }

    // ===========================================================================
    // ОПРОС
    // ===========================================================================

    private async poll(): Promise<void> {
        if (!this.running) return

        try {
            await this.pollOnce()
        } catch (e) {
            log.error('Неожиданная ошибка в цикле опроса', e)
        }

        if (this.running) {
            this.timer = setTimeout(() => void this.poll(), this.intervalMs)
        }
    }

    private async pollOnce(): Promise<void> {
        const status = this.statusConfig
        if (!status) return

        try {
            const value = await this.session.readParameter(status.runStatusKey)
            const isRunning = this.checkRunning(value, status)

            this.updateSnapshot({
                state: isRunning ? 'running' : 'stopped',
                lastReadAt: new Date().toISOString(),
                consecutiveFailures: 0,
                lastError: null,
            })
        } catch (e) {
            const failures = this.snapshot.consecutiveFailures + 1
            const errorMessage = (e as Error).message

            if (failures < FAILURES_TO_UNKNOWN) {
                // Первый провал — оставляем состояние, копим счётчик
                this.updateSnapshot({
                    consecutiveFailures: failures,
                    lastError: errorMessage,
                })
            } else {
                // Два провала подряд — unknown
                this.updateSnapshot({
                    state: 'unknown',
                    consecutiveFailures: failures,
                    lastError: errorMessage,
                })
            }
        }
    }

    // ===========================================================================
    // ПРОВЕРКА СОСТОЯНИЯ
    // ===========================================================================

    /**
     * Проверяет, считается ли привод работающим по прочитанному значению.
     *
     *   mode: 'bit'   — работает, если установлен хотя бы один из data-битов
     *   mode: 'value' — работает, если значение совпадает с любым из data
     */
    private checkRunning(value: number, status: ProfileStatus): boolean {
        if (status.mode === 'bit') {
            return status.data.some((bit) => (value & (1 << bit)) !== 0)
        }
        // mode === 'value'
        return status.data.includes(value)
    }

    // =============================================================================
    // ВНУТРЕННЕЕ: ОБНОВЛЕНИЕ СНИМКА
    // =============================================================================

    private updateSnapshot(patch: Partial<RunStatusSnapshot>): void {
        const next: RunStatusSnapshot = {
            ...this.snapshot,
            ...patch,
        }

        const changed =
            next.state !== this.snapshot.state ||
            next.lastError !== this.snapshot.lastError ||
            next.lastReadAt !== this.snapshot.lastReadAt

        this.snapshot = next

        if (changed) {
            for (const listener of this.listeners) {
                try {
                    listener(this.getSnapshot())
                } catch (e) {
                    log.error('Ошибка в подписчике RunStatusPoller', e)
                }
            }
        }
    }

    // =============================================================================
    // ПРОВЕРКА УСТАРЕВАНИЯ
    // =============================================================================

    isStale(): boolean {
        if (!this.snapshot.lastReadAt) return true

        const lastRead = new Date(this.snapshot.lastReadAt).getTime()
        const threshold = this.intervalMs * STALE_MULTIPLIER

        return Date.now() - lastRead > threshold
    }
}