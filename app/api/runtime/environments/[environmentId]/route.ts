import { projectRuntime } from '@core/runtime'
import { ok, readJson, uuidParam, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject } from '@/app/api/_lib/runtime'

type Params = { params: Promise<{ environmentId: string }> }

async function environmentIdOf(ctx: Params): Promise<string> {
    return uuidParam((await ctx.params).environmentId, 'environmentId')
}

/** Тело — окружение целиком без id. Смена порта или скорости переоткрывает канал. */
export async function PATCH(request: Request, ctx: Params) {
    return withErrorHandling(async () => {
        checkProject(request)
        const id = await environmentIdOf(ctx)
        return ok({ project: await projectRuntime.updateEnvironment(id, await readJson(request)) })
    })
}

/** Протокол убирается с ПК вместе с проводами к его порту. */
export async function DELETE(request: Request, ctx: Params) {
    return withErrorHandling(async () => {
        checkProject(request)
        return ok({ project: await projectRuntime.removeEnvironment(await environmentIdOf(ctx)) })
    })
}
