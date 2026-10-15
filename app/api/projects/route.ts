import { z } from 'zod'
import { createProject, listProjectSummaries } from '@core/projects'
import { projectRuntime } from '@core/runtime'
import { created, ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'

export const dynamic = 'force-dynamic'

export async function GET() {
    return withErrorHandling(async () =>
        ok({
            projects: await listProjectSummaries(),
            openProjectId: projectRuntime.getSnapshot()?.project.meta.projectId ?? null,
        })
    )
}

/** Протоколы добавляются потом на схеме — на ПК. */
const CreateSchema = z
    .object({
        name: z.string().trim().min(1, 'Имя проекта не может быть пустым').max(200),
    })
    .strict()

export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const { name } = CreateSchema.parse(await readJson(request))
        const { project, fileName } = await createProject(name)
        return created({ projectId: project.meta.projectId, fileName })
    })
}