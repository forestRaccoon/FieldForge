import { isProtocolError } from './errors'

/** Итог одной попытки обмена; повтор — отдельная попытка. */
export type TransactionOutcome = 'ok' | 'timeout' | 'frame' | 'exception' | 'link'

/** Счётчики обмена с одним устройством — как его видно на линии. */
export interface LinkStatsSnapshot {
    /** Попыток, вместе с повторами. */
    requests: number
    ok: number
    timeouts: number
    /** Испорченный ответ: CRC, длина, чужая функция. */
    frame: number
    /** Устройство ответило кодом ошибки — связь при этом есть. */
    exceptions: number
    /** Порт или сокет не открылся, соединение оборвалось. */
    link: number
    retries: number
    /** Время ответа, мс (по попыткам с ответом): последнее, среднее, наибольшее. */
    lastMs: number | null
    avgMs: number | null
    maxMs: number | null
    /** Последние попытки (до RECENT_WINDOW): сколько без ответа — для цвета провода. */
    recent: { total: number; failed: number }
    lastError: string | null
    lastErrorAt: string | null
    lastOkAt: string | null
}

export const RECENT_WINDOW = 50

interface Unit {
    s: LinkStatsSnapshot
    answeredMs: number
    answered: number
    /** true — попытка без ответа. */
    window: boolean[]
}

/**
 * Счётчики линии по устройствам. Ключ выбирает драйвер (адрес на шине, host:port/unit, устройство BACnet);
 * version растёт с каждой записью — по нему среда решает, слать ли обновление в окно.
 */
export class LinkStats {
    private readonly units = new Map<string, Unit>()
    private changes = 0

    get version(): number {
        return this.changes
    }

    record(key: string, outcome: TransactionOutcome, ms: number, retry: boolean, error?: string): void {
        let unit = this.units.get(key)
        if (!unit) {
            unit = { s: emptySnapshot(), answeredMs: 0, answered: 0, window: [] }
            this.units.set(key, unit)
        }
        const s = unit.s
        const now = new Date().toISOString()
        s.requests++
        if (retry) s.retries++
        const answered = outcome === 'ok' || outcome === 'exception'
        if (answered) {
            const rounded = Math.round(ms)
            unit.answered++
            unit.answeredMs += rounded
            s.lastMs = rounded
            s.avgMs = Math.round(unit.answeredMs / unit.answered)
            s.maxMs = Math.max(s.maxMs ?? 0, rounded)
        }
        if (outcome === 'ok') {
            s.ok++
            s.lastOkAt = now
        } else {
            if (outcome === 'timeout') s.timeouts++
            else if (outcome === 'frame') s.frame++
            else if (outcome === 'exception') s.exceptions++
            else s.link++
            s.lastError = error ?? outcome
            s.lastErrorAt = now
        }
        unit.window.push(!answered)
        if (unit.window.length > RECENT_WINDOW) unit.window.shift()
        s.recent = { total: unit.window.length, failed: unit.window.filter(Boolean).length }
        this.changes++
    }

    get(key: string): LinkStatsSnapshot | null {
        const unit = this.units.get(key)
        return unit ? { ...unit.s, recent: { ...unit.s.recent } } : null
    }

    reset(): void {
        this.units.clear()
        this.changes++
    }
}

function emptySnapshot(): LinkStatsSnapshot {
    return {
        requests: 0,
        ok: 0,
        timeouts: 0,
        frame: 0,
        exceptions: 0,
        link: 0,
        retries: 0,
        lastMs: null,
        avgMs: null,
        maxMs: null,
        recent: { total: 0, failed: 0 },
        lastError: null,
        lastErrorAt: null,
        lastOkAt: null,
    }
}

/** Ошибка попытки → итог для счётчиков; отмена, отключение и невозможный запрос на линию не выходили — null. */
export function outcomeOf(e: unknown): TransactionOutcome | null {
    if (!isProtocolError(e)) return 'link'
    switch (e.kind) {
        case 'timeout':
        case 'frame':
        case 'exception':
        case 'link':
            return e.kind
        default:
            return null
    }
}

/**
 * Одна попытка обмена с замером времени: итог уходит в счётчики, результат или ошибка — дальше как есть.
 * prepare — открыть порт или сокет: его ошибка считается попыткой, а время — нет (это не время ответа устройства).
 */
export async function measured<T>(
    stats: LinkStats | undefined,
    key: string,
    retry: boolean,
    fn: () => Promise<T>,
    prepare?: () => Promise<void>
): Promise<T> {
    let started = performance.now()
    try {
        if (prepare) {
            await prepare()
            started = performance.now()
        }
        const result = await fn()
        stats?.record(key, 'ok', performance.now() - started, retry)
        return result
    } catch (e) {
        const outcome = outcomeOf(e)
        if (outcome) stats?.record(key, outcome, performance.now() - started, retry, (e as Error).message)
        throw e
    }
}

export type LinkQuality = 'good' | 'poor' | 'bad' | 'unknown'

/** По последним попыткам: без ответа половина и больше — «почти не отвечает», от 5 % — «есть потери». */
export function linkQuality(s: LinkStatsSnapshot | null | undefined): LinkQuality {
    if (!s || s.recent.total < 5) return 'unknown'
    const failed = s.recent.failed / s.recent.total
    return failed >= 0.5 ? 'bad' : failed >= 0.05 ? 'poor' : 'good'
}
