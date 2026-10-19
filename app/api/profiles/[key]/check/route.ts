import { AppError, getLinkResource } from '@core/models'
import { profileRegistry } from '@core/profiles'
import {
    prepareProfileCheck,
    projectRuntime,
    runProfileCheck,
    toErrorPayload,
    type ProfileCheckStreamEvent,
} from '@core/runtime'
import { profileKeyParam, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { sseResponse } from '@/app/api/_lib/sse'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ key: string }> }

/**
 * Проверка профиля на приводе без проекта: { environment, address } → поток ProfileCheckStreamEvent.
 * Ошибки до открытия порта (настройки, адрес, порт занят проектом) — обычным JSON. Отмена — закрыть запрос.
 */
export async function POST(request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const key = profileKeyParam((await ctx.params).key)
        const profile = await profileRegistry.getOrLoad(key)
        if (!profile) throw new AppError('profile-not-found', `Профиль не найден: ${key}`, { key })

        // Порт, на котором открытый проект держит связь, второй раз не открыть
        const snapshot = projectRuntime.getSnapshot()
        const busy = new Set<string>()
        for (const env of snapshot?.project.environments ?? []) {
            const resource = getLinkResource(env.link)
            if (resource && snapshot?.connections[env.id]?.enabled) busy.add(resource)
        }
        const prepared = prepareProfileCheck(profile, await readJson(request), busy)

        const controller = new AbortController()
        return sseResponse(request, (rawSend, close) => {
            const send = (event: ProfileCheckStreamEvent) => rawSend(event)
            void runProfileCheck(profile, prepared, controller.signal, (progress) => send({ type: 'progress', progress }))
                .then((items) => send({ type: 'done', items, cancelled: controller.signal.aborted }))
                .catch((e) => send({ type: 'error', error: toErrorPayload(e) }))
                .finally(close)
            return () => controller.abort()
        })
    })
}
