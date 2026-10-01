import { z } from 'zod'
import { projectRuntime } from '@core/runtime'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject, deviceIdOf, type DeviceParams } from '@/app/api/_lib/runtime'

const BodySchema = z
    .object({
        values: z
            .record(z.string().min(1), z.union([z.number().finite(), z.string()]))
            .refine((v) => Object.keys(v).length > 0 && Object.keys(v).length <= 500, 'От 1 до 500 параметров'),
        /** Записать параметры editMode "stop" при неизвестном состоянии привода. */
        force: z.boolean().default(false),
    })
    .strict()

/**
 * Без request.signal: если пользователь уйдёт со страницы,
 * начатая пачка записи доходит до конца, а не обрывается на середине.
 */
export async function POST(request: Request, ctx: DeviceParams) {
    return withErrorHandling(async () => {
        checkProject(request)
        const deviceId = await deviceIdOf(ctx)
        const { values, force } = BodySchema.parse(await readJson(request))
        return ok(await projectRuntime.write(deviceId, values, { force }))
    })
}