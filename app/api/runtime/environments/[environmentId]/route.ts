import { ok, readJson, uuidParam, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'

type Params = { params: Promise<{ environmentId: string }> }

async function environmentIdOf(ctx: Params): Promise<string> {
    return uuidParam((await ctx.params).environmentId, 'environmentId')
}

/** Тело — окружение целиком без id. Смена порта или скорости переоткрывает канал. */
export async function PATCH(request: Request, ctx: Params) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        const id = await environmentIdOf(ctx)
        return ok({ project: await runtime.updateEnvironment(id, await readJson(request)) })
    })
}

/** Протокол убирается с ПК вместе с проводами к его порту. */
export async function DELETE(request: Request, ctx: Params) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        return ok({ project: await runtime.removeEnvironment(await environmentIdOf(ctx)) })
    })
}
