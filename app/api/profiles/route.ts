import { NextResponse } from 'next/server'
import { z } from 'zod'
import { profileRegistry, importProfile } from '@core/profiles'
import { ok, created, errors, withErrorHandling } from '@/app/api/_lib/respond'

// =============================================================================
// GET — список профилей
// =============================================================================

/**
 * Возвращает все профили в каталоге, сгруппированные по вендору → модели → версии.
 *
 * Формат:
 *   [
 *     {
 *       code: "veda-mc.vf-101",
 *       vendor: "VEDA MC",
 *       model: "VF-101",
 *       versions: [
 *         { key: "...@1.0.0", version: "1.0.0", type: {...}, ... },
 *         { key: "...@1.1.0", version: "1.1.0", type: {...}, ... }
 *       ]
 *     }
 *   ]
 */
export async function GET(): Promise<NextResponse> {
    return withErrorHandling(async () => {
        // Перезагружаем каталог с диска при каждом запросе — избегаем проблем с кэшем
        const reloadResult = await profileRegistry.reload()
        const all = profileRegistry.getAll()

        // Группируем по code
        const grouped = new Map<
            string,
            {
                code: string
                vendor: string
                model: string
                type: { en: string; ru: string }
                versions: Array<{
                    key: string
                    version: string
                    protocols: string[]
                }>
            }
        >()

        for (const profile of all) {
            const key = `${profile.code}@${profile.version}`
            let entry = grouped.get(profile.code)

            if (!entry) {
                entry = {
                    code: profile.code,
                    vendor: profile.vendor,
                    model: profile.model,
                    type: profile.type,
                    versions: [],
                }
                grouped.set(profile.code, entry)
            }

            entry.versions.push({
                key,
                version: profile.version,
                protocols: [...profile.protocols],
            })
        }

        for (const entry of grouped.values()) {
            entry.versions.sort((a, b) =>
                b.version.localeCompare(a.version, undefined, { numeric: true })
            )
        }

        return ok({
            entries: Array.from(grouped.values()),
            errors: reloadResult.errors,
        })
    })
}

// =============================================================================
// POST — импорт профиля
// =============================================================================

const ImportBodySchema = z.object({
    /** JSON-профиль как объект или как строка. */
    profile: z.union([z.string(), z.unknown()]),
    /** Если true — перезаписать существующий профиль с тем же ключом. */
    overwrite: z.boolean().optional().default(false),
})

export async function POST(request: Request): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const body = await request.json()
        const input = ImportBodySchema.parse(body)

        const result = await importProfile(input.profile, {
            allowOverwrite: input.overwrite,
        })

        if (!result.ok) {
            switch (result.error.type) {
                case 'schema':
                case 'invalid-json':
                    return errors.badRequest(result.error.message, result.error.details)
                case 'code-conflict':
                    return errors.conflict(result.error.message, result.error.conflicts)
                case 'needs-overwrite-confirmation':
                    return errors.conflict(result.error.message)
                case 'save-failed':
                    return errors.internal(result.error.message)
            }
        }

        return created({
            profile: result.profile,
            overwritten: result.overwritten,
        })
    })
}