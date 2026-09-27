import { NextResponse } from 'next/server'
import { z } from 'zod'
import { LocalizedSchema } from '@core/models'
import {
    loadVendorMeta,
    saveVendorMeta,
    ensureVendorMeta,
} from '@core/profiles'
import { ok, errors, withErrorHandling } from '@/app/api/_lib/respond'

// =============================================================================
// СХЕМА
// =============================================================================

const UpdateVendorMetaSchema = z.object({
    name: z.string().min(1),
    description: LocalizedSchema.optional(),
    website: z.string().url().optional().or(z.literal('')),
})

// =============================================================================
// PUT — сохранение метаданных вендора
// =============================================================================

export async function PUT(
    request: Request,
    { params }: { params: Promise<{ vendorCode: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { vendorCode } = await params
        const code = decodeURIComponent(vendorCode)

        const body = await request.json()
        const input = UpdateVendorMetaSchema.parse(body)

        // Проверяем, что вендор существует (есть хотя бы один профиль или _vendor.json)
        const existing = await loadVendorMeta(code)
        if (!existing) {
            // Создаём метаданные с нуля
            await ensureVendorMeta(code, input.name)
        }

        const meta = {
            code,
            name: input.name,
            description: input.description,
            website: input.website || undefined,
            icon: existing?.icon,
        }

        await saveVendorMeta(meta)

        return ok({
            vendor: {
                ...meta,
                iconUrl: meta.icon
                    ? `/api/profiles/vendors/${encodeURIComponent(code)}/icon`
                    : null,
            },
        })
    })
}