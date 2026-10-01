import { z } from 'zod'
import { projectRuntime } from '@core/runtime'
import { created, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject } from '@/app/api/_lib/runtime'

const BodySchema = z.object({ devices: z.array(z.unknown()).min(1).max(255) }).strict()

/** Каждый элемент — AddDeviceRequest: { address, profileRef?, name?, method? }. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        checkProject(request)
        const { devices } = BodySchema.parse(await readJson(request))
        return created({ deviceIds: await projectRuntime.addDevices(devices) })
    })
}