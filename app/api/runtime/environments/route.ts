import { created, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'

/** Новый протокол ПК. Тело — окружение целиком без id. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        return created(await runtime.addEnvironment(await readJson(request)))
    })
}
