import { z } from 'zod'
import { created, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'

const BodySchema = z.object({ devices: z.array(z.unknown()).min(1).max(255) }).strict()

/** Каждый элемент — AddDeviceRequest: { address, profileRef?, name?, method? }. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        const { devices } = BodySchema.parse(await readJson(request))
        return created({ deviceIds: await runtime.addDevices(devices) })
    })
}