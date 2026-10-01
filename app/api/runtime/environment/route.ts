import { projectRuntime } from '@core/runtime'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject } from '@/app/api/_lib/runtime'

/** Тело — окружение целиком без id. Смена порта или скорости переоткрывает канал. */
export async function PATCH(request: Request) {
    return withErrorHandling(async () => {
        checkProject(request)
        return ok({ project: await projectRuntime.updateEnvironment(await readJson(request)) })
    })
}