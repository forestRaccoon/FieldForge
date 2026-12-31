import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'

/** Журнал записи открытого проекта (для акта ПНР): строка на параметр, новые в конце. */
export async function GET(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        return ok({ entries: await runtime.getWriteJournal() })
    })
}
