import { projectRuntime } from '@core/runtime'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject } from '@/app/api/_lib/runtime'

/** { deviceIds, noteIds } — удаление выделенного одним шагом отмены. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        checkProject(request)
        return ok({ project: await projectRuntime.removeNodes(await readJson(request)) })
    })
}
