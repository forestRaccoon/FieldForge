import type { Profile } from '@core/models'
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
 *   running   — работает (бит runBit установлен)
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

    /** Текущее состояние. */
    private snapshot: RunStatusSnapshot = {
        state: 'unknown',
        lastReadAt: null,
        consecutiveFailures: 0,
        lastError: null,
    }

    /** Таймер для циклов. */
    private timer: NodeJS.Timeout | null = null

    /** Флаг: идёт ли цикл. */
    private running = false

    /** Подписчики на изменения. */
    private listeners: Set<Listener> = new Set()

    /** Индекс: key параметра runStatusKey. */
    private readonly runStatusKey: string | null

    /** Номер бита. */
    private readonly runBit: number | null

    constructor(
        session: DeviceSession,
        profile: Profile,
        options: RunStatusPollerOptions = {}
    ) {
        this.session = session
        this.profile = profile

        const requested = options.intervalMs ?? DEFAULT_POLL_INTERVAL_MS
        this.intervalMs = Math.max(requested, MIN_POLL_INTERVAL_MS)

        // Достаём конфигурацию из status профиля
        if (profile.status) {
            this.runStatusKey = profile.status.runStatusKey
            this.runBit = profile.status.runBit
        } else {
            this.runStatusKey = null
            this.runBit = null
        }
    }

    // ===========================================================================
    // УПРАВЛЕНИЕ ЦИКЛОМ
    // ===========================================================================

    /**
     * Запускает циклический опрос.
     * Если уже запущен — ничего не делает.
     * Если в профиле нет status — сразу переводит в unknown и не опрашивает.
     */
    start(): void {
        if (this.running) return

        if (!this.runStatusKey || this.runBit === null) {
            log.warn(
                `Запуск RunStatusPoller для профиля "${this.profile.code}" без status — опрос невозможен`
            )
            this.updateSnapshot({
                state: 'unknown',
                lastError: 'В профиле не задан status.runStatusKey',
            })
            return
        }

        this.running = true
        log.info(`Запущен опрос runStatus (интервал ${this.intervalMs} мс)`)

        // Первый опрос — сразу, чтобы не ждать интервал
        void this.poll()
    }

    /**
     * Останавливает циклический опрос.
     */
    stop(): void {
        if (!this.running) return
        this.running = false

        if (this.timer) {
            clearTimeout(this.timer)
            this.timer = null
        }

        log.info('Опрос runStatus остановлен')
    }

    /**
     * Возвращает текущий снимок состояния.
     */
    getSnapshot(): RunStatusSnapshot {
        return { ...this.snapshot }
    }

    /**
     * Подписка на изменения состояния.
     * Возвращает функцию отписки.
     */
    subscribe(listener: Listener): () => void {
        this.listeners.add(listener)

        // Сразу отдаём текущее состояние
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
            // pollOnce уже обрабатывает ошибки, сюда попадаем только при совсем неожиданных
            log.error('Неожиданная ошибка в цикле опроса', e)
        }

        // Планируем следующий опрос
        if (this.running) {
            this.timer = setTimeout(() => void this.poll(), this.intervalMs)
        }
    }

    private async pollOnce(): Promise<void> {
        if (!this.runStatusKey || this.runBit === null) return

        try {
            const value = await this.session.readParameter(this.runStatusKey)
            const runBitSet = (value & (1 << this.runBit)) !== 0

            this.updateSnapshot({
                state: runBitSet ? 'running' : 'stopped',
                lastReadAt: new Date().toISOString(),
                consecutiveFailures: 0,
                lastError: null,
            })
        } catch (e) {
            const failures = this.snapshot.consecutiveFailures + 1
            const errorMessage = (e as Error).message

            // Проверяем: не устарел ли статус
            if (failures < FAILURES_TO_UNKNOWN) {
                // Первый провал — оставляем предыдущее состояние, но копим счётчик
                this.updateSnapshot({
                    consecutiveFailures: failures,
                    lastError: errorMessage,
                })
            } else {
                // Два провала подряд — состояние неизвестно
                this.updateSnapshot({
                    state: 'unknown',
                    consecutiveFailures: failures,
                    lastError: errorMessage,
                })
            }
        }
    }

    // ===========================================================================
    // ВНУТРЕННЕЕ: ОБНОВЛЕНИЕ СНИМКА
    // ===========================================================================

    private updateSnapshot(patch: Partial<RunStatusSnapshot>): void {
        const next: RunStatusSnapshot = {
            ...this.snapshot,
            ...patch,
        }

        // Проверяем, изменилось ли что-то существенное — чтобы не дёргать подписчиков зря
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

    // ===========================================================================
    // ПРОВЕРКА УСТАРЕВАНИЯ
    // ===========================================================================

    /**
     * Проверяет, устарел ли последний успешный статус.
     * Устаревшим считается, если с момента последнего успешного чтения
     * прошло больше, чем STALE_MULTIPLIER × intervalMs.
     */
    isStale(): boolean {
        if (!this.snapshot.lastReadAt) return true

        const lastRead = new Date(this.snapshot.lastReadAt).getTime()
        const threshold = this.intervalMs * STALE_MULTIPLIER

        return Date.now() - lastRead > threshold
    }
}