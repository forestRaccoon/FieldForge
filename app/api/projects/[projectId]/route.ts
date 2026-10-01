import { deleteProjectById } from '@core/projects'
import { projectRuntime } from '@core/runtime'
import { ok, uuidParam, withErrorHandling } from '@/app/api/_lib/respond'

type Ctx = { params: Promise<{ projectId: string }> }

/** Открытый проект сначала закрывается: освобождается порт, останавливается опрос. */
export async function DELETE(_request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const projectId = uuidParam((await ctx.params).projectId, 'projectId')
        if (projectRuntime.getSnapshot()?.project.meta.projectId === projectId) await projectRuntime.close()
        await deleteProjectById(projectId)
        return ok({ projectId, deleted: true })
    })
}