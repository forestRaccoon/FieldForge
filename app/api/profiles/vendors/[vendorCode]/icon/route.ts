import fs from 'node:fs/promises'
import path from 'node:path'
import { loadVendorMeta, getVendorIconPath } from '@core/profiles'

const MIME_BY_EXT: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
}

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

    const iconPath = getVendorIconPath(code, meta.icon)

    try {
        const file = await fs.readFile(iconPath)
        const ext = path.extname(meta.icon).toLowerCase()
        const contentType = MIME_BY_EXT[ext] ?? 'application/octet-stream'

        return new Response(file, {
            headers: {
                'Content-Type': contentType,
                'Cache-Control': 'public, max-age=3600',
            },
        })
    } catch {
        return new Response('Not found', { status: 404 })
    }
}