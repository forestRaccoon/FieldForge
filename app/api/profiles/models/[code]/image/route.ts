import fs from 'node:fs/promises'
import { AppError, CODE_REGEX } from '@core/models'
import { MIME_BY_IMAGE_EXT, deleteDeviceImage, loadDeviceImageInfo, profileRegistry, saveDeviceImage } from '@core/profiles'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { imageResponse } from '@/app/api/_lib/files'

const MAX_UPLOAD = 2 * 1024 * 1024

type Ctx = { params: Promise<{ code: string }> }

async function modelCode(ctx: Ctx): Promise<string> {
    let value = (await ctx.params).code
    if (value.includes('%')) {
        try {
            value = decodeURIComponent(value)
        } catch {
            // оставляем как есть — проверка ниже
        }
    }
    if (!CODE_REGEX.test(value)) throw new AppError('bad-request', `Некорректный код модели: ${value}`)
    return value
}

export async function GET(request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const info = await loadDeviceImageInfo(await modelCode(ctx))
        if (!info) throw new AppError('not-found', 'Изображения нет')
        const data = await fs.readFile(info.filePath).catch(() => null)
        if (!data) throw new AppError('not-found', 'Изображения нет')
        return imageResponse(data, MIME_BY_IMAGE_EXT[info.ext], new URL(request.url).searchParams.has('v'))
    })
}

/** Изображение можно загрузить только для модели из каталога — иначе появится папка без профилей. */
export async function POST(request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const code = await modelCode(ctx)
        await profileRegistry.ensureLoaded()
        if (profileRegistry.getByCode(code).length === 0) throw new AppError('not-found', `Модель не найдена: ${code}`)

        const form = await request.formData()
        const file = form.get('file')
        if (!(file instanceof File)) throw new AppError('bad-request', 'Файл не передан')
        if (file.size > MAX_UPLOAD) throw new AppError('bad-request', 'Файл слишком большой')

        const info = await saveDeviceImage(code, { buffer: Buffer.from(await file.arrayBuffer()), mimetype: file.type })
        return ok({ imageUrl: `/api/profiles/models/${encodeURIComponent(code)}/image?v=${Math.floor(info.mtimeMs)}` })
    })
}

export async function DELETE(_request: Request, ctx: Ctx) {
    return withErrorHandling(async () => ok({ deleted: await deleteDeviceImage(await modelCode(ctx)) }))
}