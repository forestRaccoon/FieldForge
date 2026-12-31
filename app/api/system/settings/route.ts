import fs from 'node:fs/promises'
import { z } from 'zod'
import { AppError } from '@core/models'
import { projectRuntimes } from '@core/runtime'
import { getRestartMarkerPath, getRunningAccess, readAppSettings, writeAppSettings } from '@core/system'
import { isLocalClient } from '@/app/api/_lib/guard'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
    return withErrorHandling(async () => {
        const { networkAccess, passwordHash } = await readAppSettings()
        return ok({
            settings: { networkAccess },
            hasPassword: passwordHash !== null,
            running: getRunningAccess(),
            local: isLocalClient(request),
        })
    })
}

const BodySchema = z.object({ networkAccess: z.boolean() }).strict()

/**
 * Менять сетевой доступ можно только на этом компьютере: открыть доступ «изнутри сети»
 * или закрыть его у владельца удалённо нельзя. Открыть доступ без пароля нельзя.
 * Запущено через scripts/serve.mjs — сервер перезапускается сам с новым адресом прослушивания.
 */
export async function PUT(request: Request) {
    return withErrorHandling(async () => {
        if (!isLocalClient(request)) {
            throw new AppError('forbidden', 'Сетевой доступ меняется только на этом компьютере (localhost)')
        }
        const { networkAccess } = BodySchema.parse(await readJson(request))
        const settings = await readAppSettings()
        if (networkAccess && !settings.passwordHash) {
            throw new AppError('conflict', 'Сначала задайте пароль для входа из сети', { reason: 'no-password' })
        }
        await writeAppSettings({ ...settings, networkAccess })

        const { launcher } = getRunningAccess()
        if (launcher) {
            // Ответ успевает уйти; линии закрываются, чтобы COM-порты освободились до нового запуска
            setTimeout(async () => {
                await fs.writeFile(getRestartMarkerPath(), '').catch(() => undefined)
                await projectRuntimes.closeAll().catch(() => undefined)
                process.exit(0)
            }, 300)
        }
        return ok({ restarting: launcher })
    })
}
