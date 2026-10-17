import { AppError } from '@core/models'
import { ManualMetaSchema, addManual, listManuals, profileRegistry } from '@core/profiles'
import { created, ok, withErrorHandling } from '@/app/api/_lib/respond'
import { modelCodeOf, type ModelParams } from '@/app/api/_lib/model'

export const dynamic = 'force-dynamic'

export async function GET(_request: Request, ctx: ModelParams) {
    return withErrorHandling(async () => ok({ manuals: await listManuals(await modelCodeOf(ctx)) }))
}

/**
 * Тело — сам PDF (Content-Type: application/pdf), пишется на диск потоком — сотни мегабайт не держатся в памяти.
 * Параметры в адресе: fileName, title?, fromVersion?, toVersion?.
 */
export async function POST(request: Request, ctx: ModelParams) {
    return withErrorHandling(async () => {
        const code = await modelCodeOf(ctx)
        await profileRegistry.ensureLoaded()
        if (profileRegistry.getByCode(code).length === 0) throw new AppError('not-found', `Модель не найдена: ${code}`)
        const q = new URL(request.url).searchParams
        const meta = ManualMetaSchema.parse({
            title: q.get('title') ?? undefined,
            fromVersion: q.get('fromVersion') || null,
            toVersion: q.get('toVersion') || null,
        })
        return created({ manual: await addManual(code, request.body, q.get('fileName') ?? 'manual.pdf', meta) })
    })
}
