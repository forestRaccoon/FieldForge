import fs from 'node:fs/promises'
import path from 'node:path'
import { AppError } from '@core/models'
import { assertSafeSegment } from '@core/config/paths'
import { deleteVendorIcon, getVendorIconPath, loadVendorMeta, profileRegistry, saveVendorIcon } from '@core/profiles'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { fileVersion, imageResponse } from '@/app/api/_lib/files'

const MIME: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
}

const MAX_UPLOAD = 2 * 1024 * 1024

type Ctx = { params: Promise<{ vendorCode: string }> }

async function vendorCode(ctx: Ctx): Promise<string> {
    return assertSafeSegment((await ctx.params).vendorCode, 'код производителя')
}

export async function GET(request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const code = await vendorCode(ctx)
        const meta = await loadVendorMeta(code)
        if (!meta?.icon) throw new AppError('not-found', 'Логотипа нет')
        const data = await fs.readFile(getVendorIconPath(code, meta.icon)).catch(() => null)
        if (!data) throw new AppError('not-found', 'Логотипа нет')
        const mime = MIME[path.extname(meta.icon).toLowerCase()] ?? 'application/octet-stream'
        return imageResponse(data, mime, new URL(request.url).searchParams.has('v'))
    })
}

export async function POST(request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const code = await vendorCode(ctx)
        await profileRegistry.ensureLoaded()
        if (!profileRegistry.getCatalog().some((e) => e.vendorCode === code)) {
            throw new AppError('not-found', `Производитель не найден: ${code}`, { code })
        }

        const form = await request.formData()
        const file = form.get('file')
        if (!(file instanceof File)) throw new AppError('bad-request', 'Файл не передан')
        if (file.size > MAX_UPLOAD) throw new AppError('bad-request', 'Файл слишком большой')

        let iconFile: string
        try {
            iconFile = await saveVendorIcon(code, { buffer: Buffer.from(await file.arrayBuffer()), mimetype: file.type })
        } catch (e) {
            throw new AppError('bad-request', (e as Error).message)
        }
        const version = await fileVersion(getVendorIconPath(code, iconFile))
        return ok({ iconUrl: `/api/profiles/vendors/${code}/icon?v=${version}` })
    })
}

export async function DELETE(_request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        await deleteVendorIcon(await vendorCode(ctx))
        return ok({ deleted: true })
    })
}