import { NextResponse } from 'next/server'
import {
    profileRegistry,
    loadVendorMeta,
    deleteVendorDirectory,
    loadDeviceImageInfo,
} from '@core/profiles'
import { ok, errors, withErrorHandling } from '@/app/api/_lib/respond'

// =============================================================================
// ТИПЫ ОТВЕТА
// =============================================================================

interface VendorInfo {
    code: string
    name: string
    description?: { en: string; ru: string }
    website?: string
    iconUrl: string | null
}

interface ModelVersion {
    key: string
    version: string
    protocols: string[]
}

interface VendorModel {
    code: string
    vendor: string
    model: string
    type: { en: string; ru: string }
    imageUrl: string | null
    versions: ModelVersion[]
}

// =============================================================================
// GET — один вендор с его моделями
// =============================================================================

export async function GET(
    request: Request,
    { params }: { params: Promise<{ vendorCode: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { vendorCode } = await params
        const code = decodeURIComponent(vendorCode)

        await profileRegistry.ensureLoaded()
        const all = profileRegistry.getAll()

        const vendorProfiles = all.filter((p) => {
            const dotIndex = p.code.indexOf('.')
            const profileVendor = dotIndex > 0 ? p.code.slice(0, dotIndex) : p.code
            return profileVendor === code
        })

        if (vendorProfiles.length === 0) {
            return errors.notFound(`Вендор не найден: ${code}`)
        }

        const meta = await loadVendorMeta(code)

        const vendor: VendorInfo = {
            code,
            name: meta?.name ?? vendorProfiles[0].vendor,
            description: meta?.description,
            website: meta?.website,
            iconUrl: meta?.icon
                ? `/api/profiles/vendors/${encodeURIComponent(code)}/icon`
                : null,
        }

        // Группируем профили по модели
        const byModel = new Map<string, typeof vendorProfiles>()
        for (const profile of vendorProfiles) {
            const list = byModel.get(profile.code) ?? []
            list.push(profile)
            byModel.set(profile.code, list)
        }

        // Собираем модели с версиями; картинку — параллельно
        const models: VendorModel[] = await Promise.all(
            Array.from(byModel.entries()).map(async ([modelCode, profiles]) => {
                const sortedVersions = [...profiles].sort((a, b) =>
                    b.version.localeCompare(a.version, undefined, { numeric: true })
                )

                const imageInfo = await loadDeviceImageInfo(modelCode)

                return {
                    code: modelCode,
                    vendor: profiles[0].vendor,
                    model: profiles[0].model,
                    type: profiles[0].type,
                    imageUrl: imageInfo
                        ? `/api/profiles/models/${encodeURIComponent(modelCode)}/image`
                        : null,
                    versions: sortedVersions.map((p) => ({
                        key: `${p.code}@${p.version}`,
                        version: p.version,
                        protocols: [...p.protocols],
                    })),
                }
            })
        )

        models.sort((a, b) => a.model.localeCompare(b.model))

        return ok({ vendor, models })
    })
}

// =============================================================================
// DELETE — удаление вендора со всеми профилями
// =============================================================================

export async function DELETE(
    request: Request,
    { params }: { params: Promise<{ vendorCode: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { vendorCode } = await params
        const code = decodeURIComponent(vendorCode)

        const deleted = await deleteVendorDirectory(code)
        if (!deleted) {
            return errors.notFound(`Вендор не найден: ${code}`)
        }

        await profileRegistry.reload()

        return ok({ code, deleted: true })
    })
}