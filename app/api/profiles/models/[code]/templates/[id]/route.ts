import { deleteTemplate, getTemplate, toTemplateFile, updateTemplateMeta } from '@core/profiles'
import { attachment, ok, readJson, uuidParam, withErrorHandling } from '@/app/api/_lib/respond'
import { modelCodeOf } from '@/app/api/_lib/model'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ code: string; id: string }> }

const idOf = async (ctx: Params) => uuidParam((await ctx.params).id, 'id шаблона')

/** ?download — файл шаблона для переноса на другой компьютер. */
export async function GET(request: Request, ctx: Params) {
    return withErrorHandling(async () => {
        const code = await modelCodeOf(ctx)
        const template = await getTemplate(code, await idOf(ctx))
        if (!new URL(request.url).searchParams.has('download')) return ok({ template })
        const name = `${code}-${template.name}`.replace(/[\\/:*?"<>|]+/g, '_')
        return attachment(JSON.stringify(toTemplateFile(code, template), null, 4), `${name}.json`, 'application/json')
    })
}

/** { name?, description? } */
export async function PATCH(request: Request, ctx: Params) {
    return withErrorHandling(async () => {
        const code = await modelCodeOf(ctx)
        return ok({ template: await updateTemplateMeta(code, await idOf(ctx), (await readJson(request)) as never) })
    })
}

export async function DELETE(_request: Request, ctx: Params) {
    return withErrorHandling(async () => {
        await deleteTemplate(await modelCodeOf(ctx), await idOf(ctx))
        return ok({ deleted: true })
    })
}
