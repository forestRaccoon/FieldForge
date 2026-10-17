import { AppError, CODE_REGEX } from '@core/models'

export type ModelParams = { params: Promise<{ code: string }> }

/** code модели из адреса: vendor.model, только [a-z0-9-]. */
export async function modelCodeOf(ctx: { params: Promise<{ code: string }> }): Promise<string> {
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
