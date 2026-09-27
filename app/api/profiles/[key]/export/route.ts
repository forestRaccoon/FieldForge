import { NextResponse } from 'next/server'
import { exportProfile } from '@core/profiles'
import { withErrorHandling } from '@/app/api/_lib/respond'

export async function GET(
    request: Request,
    { params }: { params: Promise<{ key: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { key } = await params
        const decodedKey = decodeURIComponent(key)

        const json = await exportProfile(decodedKey)

        // Имя файла — из ключа, безопасное
        const fileName = `${decodedKey.replace(/[^a-z0-9.@-]/gi, '_')}.json`

        return new NextResponse(json, {
            status: 200,
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Disposition': `attachment; filename="${fileName}"`,
            },
        })
    })
}