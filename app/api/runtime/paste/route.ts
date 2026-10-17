import { projectRuntime } from '@core/runtime'
import { created, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject } from '@/app/api/_lib/runtime'

/** Вставка скопированных устройств, проводов между ними и комментариев. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        checkProject(request)
        return created(await projectRuntime.paste(await readJson(request)))
    })
}
