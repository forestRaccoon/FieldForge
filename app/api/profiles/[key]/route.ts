import { AppError } from '@core/models'
import { profileRegistry } from '@core/profiles'
import { projectRuntime } from '@core/runtime'
import { ok, profileKeyParam, withErrorHandling } from '@/app/api/_lib/respond'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ key: string }> }

export async function GET(_request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const key = profileKeyParam((await ctx.params).key)
        const profile = await profileRegistry.getOrLoad(key)
        if (!profile) throw new AppError('profile-not-found', `Профиль не найден: ${key}`, { key })
        return ok({ profile, warnings: profileRegistry.getWarnings(key) })
    })
}

/** Профиль, который использует открытый проект, удалить нельзя. */
export async function DELETE(_request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const key = profileKeyParam((await ctx.params).key)
        const open = projectRuntime.getSnapshot()
        if (open?.project.devices.some((d) => d.profileRef === key)) {
            throw new AppError('conflict', `Профиль ${key} используется открытым проектом`, { key, reason: 'in-use' })
        }
        if (!(await profileRegistry.remove(key))) {
            throw new AppError('profile-not-found', `Профиль не найден: ${key}`, { key })
        }
        return ok({ key, deleted: true })
    })
}