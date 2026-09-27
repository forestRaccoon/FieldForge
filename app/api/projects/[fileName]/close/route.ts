import { NextResponse } from 'next/server'
import { sessionRegistry } from '@/app/api/_lib/sessionRegistry'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'

export async function POST(
    request: Request,
    { params }: { params: Promise<{ fileName: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { fileName } = await params
        const decoded = decodeURIComponent(fileName)

        await sessionRegistry.close(decoded)

        return ok({ fileName: decoded, closed: true })
    })
}