import { z } from 'zod'
import { SECTION_NAMES, UuidSchema } from '@core/models'
import { projectRuntime } from '@core/runtime'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject } from '@/app/api/_lib/runtime'

const BodySchema = z.object({ deviceId: UuidSchema, section: z.enum(SECTION_NAMES) }).strict()

/** Включить авто-обновление вкладки (одновременно активно одно). */
export async function PUT(request: Request) {
    return withErrorHandling(async () => {
        checkProject(request)
        const target = BodySchema.parse(await readJson(request))
        projectRuntime.setWatch(target)
        return ok({ watch: target })
    })
}

export async function DELETE(request: Request) {
    return withErrorHandling(async () => {
        checkProject(request)
        projectRuntime.setWatch(null)
        return ok({ watch: null })
    })
}