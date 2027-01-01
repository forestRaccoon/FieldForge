import { benchRegistry } from '@core/bench'
import { sseResponse } from '@/app/api/_lib/sse'

export const dynamic = 'force-dynamic'

/** Изменения собираются: окно получает не больше ~7 снимков в секунду, сколько бы ни было опросов. */
const THROTTLE_MS = 150

/** Поток стенда: настройки, состояние опросов и новые строки журнала. Первый снимок — сразу. */
export async function GET(request: Request) {
    await benchRegistry.ensureLoaded()
    return sseResponse(request, (send) => {
        const cursors = new Map<string, number>()
        let timer: ReturnType<typeof setTimeout> | null = null
        const flush = () => {
            timer = null
            send(benchRegistry.snapshot(cursors))
        }
        flush()
        const off = benchRegistry.onChange(() => {
            timer ??= setTimeout(flush, THROTTLE_MS)
        })
        return () => {
            off()
            if (timer) clearTimeout(timer)
        }
    })
}
