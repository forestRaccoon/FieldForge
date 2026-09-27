import { NextResponse } from 'next/server'
import { packProject } from '@core/projects'
import { withErrorHandling, errors } from '@/app/api/_lib/respond'

export async function GET(
    request: Request,
    { params }: { params: Promise<{ fileName: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { fileName } = await params
        const decoded = decodeURIComponent(fileName)

        const pack = await packProject(decoded)
        if (!pack) {
            return errors.notFound(`Проект не найден: ${decoded}`)
        }

        const json = JSON.stringify(pack, null, 2)
        const safeName = decoded.replace(/[^a-z0-9._-]/gi, '_')

        return new NextResponse(json, {
            status: 200,
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Disposition': `attachment; filename="${safeName}.field-forge.json"`,
            },
        })
    })
}