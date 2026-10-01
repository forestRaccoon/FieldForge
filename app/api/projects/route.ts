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

const CreateSchema = z
    .object({
        name: z.string().trim().min(1, 'Имя проекта не может быть пустым').max(200),
        /** Окружение без id: { kind, link, protocol?, scan? }. */
        environment: z.record(z.string(), z.unknown()),
    })
    .strict()

export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const { name, environment } = CreateSchema.parse(await readJson(request))
        const { project, fileName } = await createProject(name, environment)
        return created({ projectId: project.meta.projectId, fileName })
    })
}