import fs from 'node:fs/promises'
import path from 'node:path'
import {
    loadVendorMeta,
    getVendorIconPath,
    saveVendorIcon,
    deleteVendorIcon,
} from '@core/profiles'
import { ok, errors, withErrorHandling } from '@/app/api/_lib/respond'

const MIME_BY_EXT: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
}

// =============================================================================
// GET — отдача иконки
// =============================================================================

export async function GET(
    request: Request,
    { params }: { params: Promise<{ vendorCode: string }> }
): Promise<Response> {
    const { vendorCode } = await params
    const code = decodeURIComponent(vendorCode)

    const meta = await loadVendorMeta(code)
    if (!meta?.icon) {
        return new Response('Not found', { status: 404 })
    }

    try {
        const file = await fs.readFile(getVendorIconPath(code, meta.icon))
        const ext = path.extname(meta.icon).toLowerCase()

        return new Response(file, {
            headers: {
                'Content-Type': MIME_BY_EXT[ext] ?? 'application/octet-stream',
                'Cache-Control': 'public, max-age=3600',
            },
        })
    } catch {
        return new Response('Not found', { status: 404 })
    }
}

// =============================================================================
// POST — загрузка иконки
// =============================================================================

export async function POST(
    request: Request,
    { params }: { params: Promise<{ vendorCode: string }> }
): Promise<Response> {
    return withErrorHandling(async () => {
        const { vendorCode } = await params
        const code = decodeURIComponent(vendorCode)

        const formData = await request.formData()
        const file = formData.get('file')

        if (!(file instanceof File)) {
            return errors.badRequest('Файл не передан')
        }

        const arrayBuffer = await file.arrayBuffer()
        const buffer = Buffer.from(arrayBuffer)

        try {
            const iconFileName = await saveVendorIcon(code, {
                buffer,
                mimetype: file.type,
            })
            return ok({
                icon: iconFileName,
                iconUrl: `/api/profiles/vendors/${encodeURIComponent(code)}/icon?v=${Date.now()}`,
            })
        } catch (e) {
            return errors.badRequest((e as Error).message)
        }
    })
}

// =============================================================================
// DELETE — удаление иконки
// =============================================================================

export async function DELETE(
    request: Request,
    { params }: { params: Promise<{ vendorCode: string }> }
): Promise<Response> {
    return withErrorHandling(async () => {
        const { vendorCode } = await params
        const code = decodeURIComponent(vendorCode)

        await deleteVendorIcon(code)
        return ok({ deleted: true })
    })
}