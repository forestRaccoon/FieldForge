import { z } from 'zod'
import { UuidSchema } from '@core/models'
import { PARAMETER_VIEWS, projectRuntime } from '@core/runtime'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject } from '@/app/api/_lib/runtime'

// Видимых строк на экране — десятки; предел защищает шину от запроса «опросить всё»
const BodySchema = z
    .object({ deviceId: UuidSchema, section: z.enum(PARAMETER_VIEWS), keys: z.array(z.string().min(1).max(64)).max(300) })
    .strict()

/** Включить авто-обновление видимых параметров (одновременно активно одно); повторный вызов меняет ключи. */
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