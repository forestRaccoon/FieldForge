import { AppError, getLinkResource } from '@core/models'
import { profileRegistry } from '@core/profiles'
import {
    portClaims,
    prepareProfileCheck,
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

        const prepared = prepareProfileCheck(profile, await readJson(request))

        // Пока идёт проверка, порт за ней: линия открытого проекта ждёт или забирает порт (проверка прерывается)
        const controller = new AbortController()
        const resource = getLinkResource(prepared.env.link)
        const owner = { projectId: 'profile-check', projectName: `Проверка профиля ${profile.model}`, environmentId: prepared.env.id }
        const holder = resource ? portClaims.claim(resource, owner, async () => controller.abort()) : null
        if (holder) {
            throw new AppError('conflict', `Порт занят проектом «${holder.projectName}» — отключите в нём связь или закройте проект`, {
                reason: 'port-busy',
            })
        }
        const release = () => {
            if (resource) portClaims.release(resource, owner)
        }

        return sseResponse(request, (rawSend, close) => {
            const send = (event: ProfileCheckStreamEvent) => rawSend(event)
            void runProfileCheck(profile, prepared, controller.signal, (progress) => send({ type: 'progress', progress }))
                .then((items) => send({ type: 'done', items, cancelled: controller.signal.aborted }))
                .catch((e) => send({ type: 'error', error: toErrorPayload(e) }))
                .finally(() => {
                    release()
                    close()
                })
            return () => controller.abort()
        })
    })
}
