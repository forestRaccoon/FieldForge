import { z } from 'zod'
import { AppError, passwordProblem } from '@core/models'
import { hashPassword, readAppSettings, writeAppSettings } from '@core/system'
import { isLocalClient } from '@/app/api/_lib/guard'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'

const BodySchema = z.object({ password: z.string() }).strict()

/** Пароль для входа из сети задаётся только на этом компьютере. Смена пароля завершает все сессии. */
export async function PUT(request: Request) {
    return withErrorHandling(async () => {
        if (!isLocalClient(request)) throw new AppError('forbidden', 'Пароль меняется только на этом компьютере (localhost)')
        const { password } = BodySchema.parse(await readJson(request))
        const problem = passwordProblem(password)
        if (problem) throw new AppError('bad-request', 'Пароль не подходит под правила', { reason: problem })
        await writeAppSettings({ ...(await readAppSettings()), passwordHash: await hashPassword(password) })
        return ok({ saved: true })
    })
}
