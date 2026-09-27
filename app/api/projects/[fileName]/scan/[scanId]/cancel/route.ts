import { NextResponse } from 'next/server'
import { scanRegistry } from '@/app/api/_lib/scanRegistry'
import { ok, errors, withErrorHandling } from '@/app/api/_lib/respond'

export async function POST(
    request: Request,
    { params }: { params: Promise<{ scanId: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { scanId } = await params

        const cancelled = scanRegistry.cancel(scanId)
        if (!cancelled) {
            return errors.notFound(`Скан не найден или уже завершён: ${scanId}`)
        }

        return ok({ scanId, cancelled: true })
    })
}