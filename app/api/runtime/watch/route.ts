import { z } from 'zod'
import { UuidSchema } from '@core/models'
import { PARAMETER_VIEWS } from '@core/runtime'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'

// Видимых строк на экране — десятки; предел защищает шину от запроса «опросить всё»
const BodySchema = z
    .object({ deviceId: UuidSchema, section: z.enum(PARAMETER_VIEWS), keys: z.array(z.string().min(1).max(64)).max(300) })
    .strict()

/** Включить авто-обновление видимых параметров (одновременно активно одно); повторный вызов меняет ключи. */
export async function PUT(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        const target = BodySchema.parse(await readJson(request))
        runtime.setWatch(target)
        return ok({ watch: target })
    })
}

export async function DELETE(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        runtime.setWatch(null)
        return ok({ watch: null })
    })
}