import { z } from 'zod'
import { AppError } from '@core/models'
import { projectRuntime } from '@core/runtime'
import { RESTART_EXIT_CODE, getRunningAccess, readAppSettings, writeAppSettings } from '@core/system'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'

export const dynamic = 'force-dynamic'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

function isLocalRequest(request: Request): boolean {
    const host = (request.headers.get('host') ?? '').toLowerCase()
    const hostname = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0]
    return LOCAL_HOSTS.has(hostname)
}

export async function GET(request: Request) {
    return withErrorHandling(async () =>
        ok({ settings: await readAppSettings(), running: getRunningAccess(), local: isLocalRequest(request) })
    )
}

const BodySchema = z.object({ networkAccess: z.boolean() }).strict()

/**
 * Менять сетевой доступ можно только на этом компьютере: открыть доступ «изнутри сети»
 * или закрыть его у владельца удалённо нельзя.
 * Запущено через scripts/serve.mjs — сервер перезапускается сам с новым адресом прослушивания.
 */
export async function PUT(request: Request) {
    return withErrorHandling(async () => {
        if (!isLocalRequest(request)) {
            throw new AppError('forbidden', 'Сетевой доступ меняется только на этом компьютере (localhost)')
        }
        const { networkAccess } = BodySchema.parse(await readJson(request))
        await writeAppSettings({ ...(await readAppSettings()), networkAccess })

        const { launcher } = getRunningAccess()
        if (launcher) {
            // Ответ успевает уйти; линии закрываются, чтобы COM-порты освободились до нового запуска
            setTimeout(() => {
                void projectRuntime.close().finally(() => process.exit(RESTART_EXIT_CODE))
            }, 300)
        }
        return ok({ restarting: launcher })
    })
}
