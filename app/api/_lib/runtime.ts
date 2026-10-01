import { projectRuntime, type RuntimeSnapshot } from '@core/runtime'
import { uuidParam } from './respond'

export const PROJECT_HEADER = 'x-project-id'

/**
 * Команды выполняются над открытым проектом. Клиент передаёт X-Project-Id —
 * вкладка, где открыт другой проект, не изменит чужой проект по ошибке.
 */
export function checkProject(request: Request): RuntimeSnapshot {
    const id = request.headers.get(PROJECT_HEADER)
    return projectRuntime.requireProject(id ? uuidParam(id, 'X-Project-Id') : undefined)
}

export type DeviceParams = { params: Promise<{ deviceId: string }> }

export async function deviceIdOf(ctx: DeviceParams): Promise<string> {
    return uuidParam((await ctx.params).deviceId, 'deviceId')
}