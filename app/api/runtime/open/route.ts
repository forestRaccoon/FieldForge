import { z } from 'zod'
import { UuidSchema } from '@core/models'
import { projectRuntimes } from '@core/runtime'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'

const BodySchema = z.object({ projectId: UuidSchema }).strict()

export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const { projectId } = BodySchema.parse(await readJson(request))
        return ok(await projectRuntimes.open(projectId))
    })
}