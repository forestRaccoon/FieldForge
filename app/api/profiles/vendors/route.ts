import { NextResponse } from 'next/server'
import { profileRegistry, loadVendorMeta } from '@core/profiles'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'

// =============================================================================
// ТИПЫ
// =============================================================================

interface VendorSummary {
    code: string
    name: string
    description?: { en: string; ru: string }
    website?: string
    iconUrl: string | null
    modelsCount: number
    versionsCount: number
}

// =============================================================================
// GET — список всех вендоров
// =============================================================================

export async function GET(): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const reloadResult = await profileRegistry.reload()
        const all = profileRegistry.getAll()

        // Группируем по вендору (первая часть code до точки)
        const byVendor = new Map<string, typeof all>()
        for (const profile of all) {
            const dotIndex = profile.code.indexOf('.')
            const vendorCode =
                dotIndex > 0 ? profile.code.slice(0, dotIndex) : profile.code
            const list = byVendor.get(vendorCode) ?? []
            list.push(profile)
            byVendor.set(vendorCode, list)
        }

        const vendors: VendorSummary[] = []

        for (const [vendorCode, profiles] of byVendor) {
            const meta = await loadVendorMeta(vendorCode)
            const uniqueModels = new Set(profiles.map((p) => p.code))

            vendors.push({
                code: vendorCode,
                name: meta?.name ?? profiles[0].vendor,
                description: meta?.description,
                website: meta?.website,
                iconUrl: meta?.icon
                    ? `/api/profiles/vendors/${encodeURIComponent(vendorCode)}/icon`
                    : null,
                modelsCount: uniqueModels.size,
                versionsCount: profiles.length,
            })
        }

        vendors.sort((a, b) => a.name.localeCompare(b.name))

        return ok({
            vendors,
            errors: reloadResult.errors,
        })
    })
}