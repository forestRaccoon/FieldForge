import { packProject } from '@core/projects'
import { attachment, uuidParam, withErrorHandling } from '@/app/api/_lib/respond'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ projectId: string }> }

export async function GET(_request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const projectId = uuidParam((await ctx.params).projectId, 'projectId')
        const { pkg, fileName } = await packProject(projectId)
        return attachment(JSON.stringify(pkg, null, 2), `${fileName}.field-forge.json`, 'application/json; charset=utf-8')
    })
}