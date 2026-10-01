import { profileRegistry } from '@core/profiles'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { describeVendor, groupByVendor } from '@/app/api/_lib/catalog'

export const dynamic = 'force-dynamic'

/** Каталог перечитывается с диска: профиль могли положить в папку вручную. */
export async function GET() {
    return withErrorHandling(async () => {
        await profileRegistry.reload()
        const groups = groupByVendor(profileRegistry.getCatalog())
        const vendors = await Promise.all(Array.from(groups, ([code, entries]) => describeVendor(code, entries)))
        vendors.sort((a, b) => a.name.localeCompare(b.name))
        return ok({ vendors, errors: profileRegistry.getErrors() })
    })
}