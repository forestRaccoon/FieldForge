import { projectRuntime } from '@core/runtime'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject } from '@/app/api/_lib/runtime'

export async function POST(request: Request) {
    return withErrorHandling(async () => {
        checkProject(request)
        await projectRuntime.disconnect()
        return ok({ connection: projectRuntime.requireProject().connection })
    })
}