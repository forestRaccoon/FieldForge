import fs from 'node:fs/promises'
import { AppError } from '@core/models'
import { MIME_BY_IMAGE_EXT } from '@core/profiles'
import { deleteProjectCover, findProjectFileName, loadProjectCover, projectCoverUrl, saveProjectCover } from '@core/projects'
import { ok, uuidParam, withErrorHandling } from '@/app/api/_lib/respond'
import { imageResponse } from '@/app/api/_lib/files'

const MAX_UPLOAD = 2 * 1024 * 1024

type Ctx = { params: Promise<{ projectId: string }> }

async function projectIdOf(ctx: Ctx): Promise<string> {
    return uuidParam((await ctx.params).projectId, 'projectId')
}

export async function GET(request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const info = await loadProjectCover(await projectIdOf(ctx))
        const data = info ? await fs.readFile(info.filePath).catch(() => null) : null
        if (!info || !data) throw new AppError('not-found', 'Изображения нет')
        return imageResponse(data, MIME_BY_IMAGE_EXT[info.ext], new URL(request.url).searchParams.has('v'))
    })
}

/** Обложка только у существующего проекта — иначе останется файл без проекта. */
export async function POST(request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const projectId = await projectIdOf(ctx)
        if (!(await findProjectFileName(projectId))) throw new AppError('project-not-found', 'Проект не найден', { projectId })

        const form = await request.formData()
        const file = form.get('file')
        if (!(file instanceof File)) throw new AppError('bad-request', 'Файл не передан')
        if (file.size > MAX_UPLOAD) throw new AppError('bad-request', 'Файл слишком большой')

        const info = await saveProjectCover(projectId, { buffer: Buffer.from(await file.arrayBuffer()), mimetype: file.type })
        return ok({ imageUrl: projectCoverUrl(projectId, info) })
    })
}

export async function DELETE(_request: Request, ctx: Ctx) {
    return withErrorHandling(async () => ok({ deleted: await deleteProjectCover(await projectIdOf(ctx)) }))
}
