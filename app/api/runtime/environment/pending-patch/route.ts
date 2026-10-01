import { projectRuntime } from '@core/runtime'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject } from '@/app/api/_lib/runtime'

/** Применить отложенные настройки шины (записан параметр скорости RS-485/CAN). */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        checkProject(request)
        return ok({ project: await projectRuntime.applyPendingLinkPatch() })
    })
}

/** Отклонить: параметр в устройстве записан, но настройки окружения не меняются. */
export async function DELETE(request: Request) {
    return withErrorHandling(async () => {
        checkProject(request)
        projectRuntime.discardPendingLinkPatch()
        return ok({ discarded: true })
    })
}