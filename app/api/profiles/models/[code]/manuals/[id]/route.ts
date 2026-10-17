import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import { ManualMetaSchema, deleteManual, getManual, getManualFilePath, replaceManualFile, updateManualMeta } from '@core/profiles'
import { ok, readJson, uuidParam, withErrorHandling } from '@/app/api/_lib/respond'
import { modelCodeOf } from '@/app/api/_lib/model'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ code: string; id: string }> }

async function paramsOf(ctx: Ctx): Promise<{ code: string; id: string }> {
    return { code: await modelCodeOf(ctx), id: uuidParam((await ctx.params).id, 'id') }
}

/** Просмотр в браузере; ?download=1 — скачать файлом. Отдаётся потоком с диска. */
export async function GET(request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const { code, id } = await paramsOf(ctx)
        const manual = await getManual(code, id)
        const disposition = new URL(request.url).searchParams.has('download') ? 'attachment' : 'inline'
        const stream = Readable.toWeb(createReadStream(getManualFilePath(code, id))) as ReadableStream<Uint8Array>
        return new Response(stream, {
            headers: {
                'Content-Type': 'application/pdf',
                'Content-Length': String(manual.size),
                'Content-Disposition': `${disposition}; filename="manual.pdf"; filename*=UTF-8''${encodeURIComponent(manual.fileName)}`,
                'X-Content-Type-Options': 'nosniff',
                'Cache-Control': 'no-cache',
            },
        })
    })
}

/** Новый файл того же руководства (тело — PDF, ?fileName=). */
export async function PUT(request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const { code, id } = await paramsOf(ctx)
        const fileName = new URL(request.url).searchParams.get('fileName') ?? 'manual.pdf'
        return ok({ manual: await replaceManualFile(code, id, request.body, fileName) })
    })
}

/** { title?, fromVersion?, toVersion? } — null снимает границу версии. */
export async function PATCH(request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const { code, id } = await paramsOf(ctx)
        return ok({ manual: await updateManualMeta(code, id, ManualMetaSchema.parse(await readJson(request))) })
    })
}

export async function DELETE(_request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const { code, id } = await paramsOf(ctx)
        await deleteManual(code, id)
        return ok({ deleted: true })
    })
}
