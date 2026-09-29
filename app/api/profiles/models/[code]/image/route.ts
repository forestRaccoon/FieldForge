import fs from 'node:fs/promises'
import {
    loadDeviceImageInfo,
    saveDeviceImage,
    deleteDeviceImage,
    MIME_BY_IMAGE_EXT,
} from '@core/profiles'
import { ok, errors, withErrorHandling } from '@/app/api/_lib/respond'

// =============================================================================
// GET — отдать изображение
// =============================================================================

export async function GET(
    request: Request,
    { params }: { params: Promise<{ code: string }> }
): Promise<Response> {
    const { code } = await params
    const decoded = decodeURIComponent(code)

    const info = await loadDeviceImageInfo(decoded)
    if (!info) {
        return new Response('Not found', { status: 404 })
    }

    try {
        const buffer = await fs.readFile(info.filePath)

        return new Response(buffer, {
            headers: {
                'Content-Type':
                    MIME_BY_IMAGE_EXT[info.ext] ?? 'application/octet-stream',
                'Cache-Control': 'public, max-age=3600',
            },
        })
    } catch {
        return new Response('Not found', { status: 404 })
    }
}

// =============================================================================
// POST — загрузка изображения
// =============================================================================

export async function POST(
    request: Request,
    { params }: { params: Promise<{ code: string }> }
): Promise<Response> {
    return withErrorHandling(async () => {
        const { code } = await params
        const decoded = decodeURIComponent(code)

        const formData = await request.formData()
        const file = formData.get('file')

        if (!(file instanceof File)) {
            return errors.badRequest('Файл не передан')
        }

        const buffer = Buffer.from(await file.arrayBuffer())

        try {
            const fileName = await saveDeviceImage(decoded, {
                buffer,
                mimetype: file.type,
            })

            return ok({
                image: fileName,
                imageUrl: `/api/profiles/models/${encodeURIComponent(decoded)}/image?v=${Date.now()}`,
            })
        } catch (e) {
            return errors.badRequest((e as Error).message)
        }
    })
}

// =============================================================================
// DELETE — удаление изображения
// =============================================================================

export async function DELETE(
    request: Request,
    { params }: { params: Promise<{ code: string }> }
): Promise<Response> {
    return withErrorHandling(async () => {
        const { code } = await params
        const decoded = decodeURIComponent(code)

        const deleted = await deleteDeviceImage(decoded)
        return ok({ deleted })
    })
}