import { projectRuntime } from '@core/runtime'
import { created, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject } from '@/app/api/_lib/runtime'

/** Новый протокол ПК. Тело — окружение целиком без id. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        checkProject(request)
        return created(await projectRuntime.addEnvironment(await readJson(request)))
    })
}
