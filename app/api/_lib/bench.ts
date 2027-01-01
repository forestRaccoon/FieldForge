import { z } from 'zod'
import { readJson, uuidParam } from './respond'

export type BenchParams = { params: Promise<{ sessionId: string }> }

export async function sessionIdOf(ctx: BenchParams): Promise<string> {
    return uuidParam((await ctx.params).sessionId, 'sessionId')
}

/** Тело — объект; поля проверяет схема подключения. */
export async function readObject(request: Request): Promise<Record<string, unknown>> {
    return z.record(z.unknown()).parse(await readJson(request))
}
