import { AppError } from '@core/models'
import { assertSafeSegment } from '@core/config/paths'
import { deleteVendorDirectory, profileRegistry } from '@core/profiles'
import { projectRuntimes } from '@core/runtime'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { describeModel, describeVendor } from '@/app/api/_lib/catalog'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ vendorCode: string }> }

export async function GET(_request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const code = assertSafeSegment((await ctx.params).vendorCode, 'код производителя')
        await profileRegistry.ensureLoaded()
        const entries = profileRegistry.getCatalog().filter((e) => e.vendorCode === code)
        if (entries.length === 0) throw new AppError('not-found', `Производитель не найден: ${code}`, { code })

        const [vendor, models] = await Promise.all([describeVendor(code, entries), Promise.all(entries.map(describeModel))])
        models.sort((a, b) => a.model.localeCompare(b.model))
        return ok({ vendor, models })
    })
}

/** Профили производителя, которые использует открытый проект, удалить нельзя. */
export async function DELETE(_request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const code = assertSafeSegment((await ctx.params).vendorCode, 'код производителя')
        const inUse = projectRuntimes.snapshots().some((open) => open.project.devices.some((d) => d.profileRef?.startsWith(`${code}.`)))
        if (inUse) {
            throw new AppError('conflict', `Профили ${code} используются открытым проектом`, { code, reason: 'in-use' })
        }
        if (!(await deleteVendorDirectory(code))) {
            throw new AppError('not-found', `Производитель не найден: ${code}`, { code })
        }
        await profileRegistry.reload()
        return ok({ code, deleted: true })
    })
}