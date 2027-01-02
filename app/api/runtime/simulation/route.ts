import { z } from 'zod'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'

const BodySchema = z.object({ enabled: z.boolean() }).strict()

/** { enabled } — имитаторы вместо оборудования для всего проекта или обратно; ответ — новый снимок. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        const { enabled } = BodySchema.parse(await readJson(request))
        return ok(await runtime.setSimulation(enabled))
    })
}
