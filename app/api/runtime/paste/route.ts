import { created, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'

/** Вставка скопированных устройств, проводов между ними и комментариев. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        return created(await runtime.paste(await readJson(request)))
    })
}
