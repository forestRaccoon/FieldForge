import { created, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'

/** { kind, a, b, addresses? } — правила соединения проверяет схема проекта. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        return created({ project: await runtime.addWire(await readJson(request)) })
    })
}
