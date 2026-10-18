import { AppError, makeProfileKey } from '@core/models'
import { listTemplates, profileRegistry, saveTemplate } from '@core/profiles'
import { created, ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { modelCodeOf, type ModelParams } from '@/app/api/_lib/model'

export const dynamic = 'force-dynamic'

export async function GET(_request: Request, ctx: ModelParams) {
    return withErrorHandling(async () => ok({ templates: await listTemplates(await modelCodeOf(ctx)) }))
}

/** { name, description?, profileVersion, values, overwrite? } — имя занято: 409 (reason template-exists). */
export async function POST(request: Request, ctx: ModelParams) {
    return withErrorHandling(async () => {
        const code = await modelCodeOf(ctx)
        const body = (await readJson(request)) as { profileVersion?: unknown }
        await profileRegistry.ensureLoaded()
        const profile = typeof body.profileVersion === 'string' ? profileRegistry.get(makeProfileKey(code, body.profileVersion)) : null
        if (!profile) throw new AppError('not-found', `Профиль не найден: ${code}@${String(body.profileVersion)}`)
        return created({ template: await saveTemplate(code, profile, body as never) })
    })
}
