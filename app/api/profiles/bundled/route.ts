import { z } from 'zod'
import { installBundledProfiles, listBundledProfiles } from '@core/profiles'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'

export const dynamic = 'force-dynamic'

/** Профили-примеры приложения и их состояние в каталоге. */
export async function GET() {
    return withErrorHandling(async () => ok({ profiles: await listBundledProfiles() }))
}

const InstallSchema = z.object({ keys: z.array(z.string().min(1).max(200)).min(1).max(100) }).strict()

/** Установить или обновить примеры по ключам. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const { keys } = InstallSchema.parse(await readJson(request))
        return ok({ written: await installBundledProfiles(keys) })
    })
}
