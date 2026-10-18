import { z } from 'zod'
import { AppError, makeProfileKey } from '@core/models'
import { TemplateFileSchema, importTemplate, profileRegistry } from '@core/profiles'
import { created, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { modelCodeOf, type ModelParams } from '@/app/api/_lib/model'

const BodySchema = z.object({ file: z.unknown(), overwrite: z.boolean().default(false) }).strict()

/** { file: содержимое файла шаблона, overwrite? } — версия профиля шаблона должна быть в каталоге. */
export async function POST(request: Request, ctx: ModelParams) {
    return withErrorHandling(async () => {
        const code = await modelCodeOf(ctx)
        const body = BodySchema.parse(await readJson(request))
        const parsed = TemplateFileSchema.safeParse(body.file)
        if (!parsed.success) throw new AppError('bad-request', 'Файл не является шаблоном конфигурации FieldForge')
        const file = parsed.data
        if (file.profileCode !== code) {
            throw new AppError('bad-request', `Шаблон относится к модели ${file.profileCode}, а не ${code}`)
        }
        await profileRegistry.ensureLoaded()
        const key = makeProfileKey(code, file.template.profileVersion)
        const profile = profileRegistry.get(key)
        if (!profile) throw new AppError('not-found', `Профиль ${key} не найден в каталоге — сначала импортируйте его`)
        return created({ template: await importTemplate(code, profile, file, body.overwrite) })
    })
}
