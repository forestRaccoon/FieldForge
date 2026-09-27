import { NextResponse } from 'next/server'
import { profileRegistry } from '@core/profiles'
import { ok, errors, withErrorHandling } from '@/app/api/_lib/respond'

// =============================================================================
// GET — получить профиль по ключу
// =============================================================================

export async function GET(
    request: Request,
    { params }: { params: Promise<{ key: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { key } = await params
        const decodedKey = decodeURIComponent(key)

        const profile = await profileRegistry.getByKey(decodedKey)
        if (!profile) {
            return errors.notFound(`Профиль не найден: ${decodedKey}`)
        }

        return ok(profile)
    })
}

// =============================================================================
// DELETE — удалить профиль
// =============================================================================

export async function DELETE(
    request: Request,
    { params }: { params: Promise<{ key: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { key } = await params
        const decodedKey = decodeURIComponent(key)

        // Проверяем, что профиль вообще существует
        const exists = profileRegistry.has(decodedKey)
        if (!exists) {
            return errors.notFound(`Профиль не найден: ${decodedKey}`)
        }

        const deleted = await profileRegistry.remove(decodedKey)
        if (!deleted) {
            return errors.notFound(`Профиль не найден: ${decodedKey}`)
        }

        return ok({ key: decodedKey, deleted: true })
    })
}