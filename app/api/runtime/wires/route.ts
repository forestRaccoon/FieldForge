import { projectRuntime } from '@core/runtime'
import { created, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject } from '@/app/api/_lib/runtime'

/** { kind, a, b, addresses? } — правила соединения проверяет схема проекта. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        checkProject(request)
        return created({ project: await projectRuntime.addWire(await readJson(request)) })
    })
}
