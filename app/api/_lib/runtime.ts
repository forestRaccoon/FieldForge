import { AppError } from '@core/models'
import { projectRuntimes, type ProjectRuntime } from '@core/runtime'
import { uuidParam } from './respond'

export const PROJECT_HEADER = 'x-project-id'

/**
 * Открыто может быть несколько проектов: команда идёт в проект вкладки из заголовка X-Project-Id,
 * поэтому вкладка с одним проектом не изменит другой.
 */
export function runtimeOf(request: Request): ProjectRuntime {
    return projectRuntimes.require(projectIdOf(request))
}

export function projectIdOf(request: Request): string {
    const id = request.headers.get(PROJECT_HEADER)
    if (!id) throw new AppError('bad-request', 'Не указан проект (X-Project-Id)')
    return uuidParam(id, 'X-Project-Id')
}

export type DeviceParams = { params: Promise<{ deviceId: string }> }

export async function deviceIdOf(ctx: DeviceParams): Promise<string> {
    return uuidParam((await ctx.params).deviceId, 'deviceId')
}
