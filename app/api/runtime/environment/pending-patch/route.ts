import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'

/** Применить отложенные настройки шины (записан параметр скорости RS-485/CAN). */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        return ok({ project: await runtime.applyPendingLinkPatch() })
    })
}

/** Отклонить: параметр в устройстве записан, но настройки окружения не меняются. */
export async function DELETE(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        runtime.discardPendingLinkPatch()
        return ok({ discarded: true })
    })
}