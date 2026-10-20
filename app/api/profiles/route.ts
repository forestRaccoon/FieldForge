import { z } from 'zod'
import { importProfile, profileRegistry } from '@core/profiles'
import { created, ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'

export const dynamic = 'force-dynamic'

/** Каталог перечитывается с диска: профиль мог быть положен в папку вручную. */
export async function GET() {
    return withErrorHandling(async () => {
        await profileRegistry.reload()
        return ok({ entries: profileRegistry.getCatalog(), errors: profileRegistry.getErrors() })
    })
}

const ImportSchema = z
    .object({
        /** Документ профиля — объект или JSON-строка. */
        profile: z.unknown(),
        overwrite: z.boolean().default(false),
    })
    .strict()

export async function POST(request: Request) {
    return withErrorHandling(async () => {
        // Профиль из каталога другого ПК сохранён с отступами: ATV600 (~1900 параметров) так весит 6–7 МБ
        const body = ImportSchema.parse(await readJson(request, 50 * 1024 * 1024))
        const result = await importProfile(body.profile, { allowOverwrite: body.overwrite })
        return created(result)
    })
}