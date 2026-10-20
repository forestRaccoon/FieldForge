import { z } from 'zod'
import { AppError } from '@core/models'
import { analyzePackage, applyPackage } from '@core/projects'
import { projectRuntime } from '@core/runtime'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'

const BodySchema = z
    .object({
        package: z.unknown(),
        /** preview — только анализ; apply — запись. */
        mode: z.enum(['preview', 'apply']).default('preview'),
        overwriteProject: z.boolean().default(false),
        overwriteProfiles: z.boolean().default(false),
    })
    .strict()

// В пакете проекта — профили с отступами: один ATV600 занимает 6–7 МБ
const MAX_PACKAGE_BYTES = 100 * 1024 * 1024

export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const body = BodySchema.parse(await readJson(request, MAX_PACKAGE_BYTES))
        const analysis = await analyzePackage(body.package)
        const projectId = analysis.project.meta.projectId

        if (projectRuntime.getSnapshot()?.project.meta.projectId === projectId) {
            throw new AppError('conflict', 'Этот проект сейчас открыт — закройте его перед импортом', {
                projectId,
                reason: 'open',
            })
        }

        const blocked = analysis.profiles.some((p) => p.status === 'conflict') || analysis.projectStatus === 'name-taken'

        if (body.mode === 'preview') {
            return ok({
                projectId,
                name: analysis.project.meta.name,
                deviceCount: analysis.project.devices.length,
                projectStatus: analysis.projectStatus,
                profiles: analysis.profiles.map(({ key, status, message }) => ({ key, status, message })),
                canApply: !blocked,
            })
        }

        const result = await applyPackage(analysis, {
            overwriteProject: body.overwriteProject,
            overwriteProfiles: body.overwriteProfiles,
        })
        return ok({ projectId, ...result })
    })
}