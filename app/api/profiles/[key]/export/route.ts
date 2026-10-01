import { parseProfileKey } from '@core/models'
import { exportProfile } from '@core/profiles'
import { attachment, profileKeyParam, withErrorHandling } from '@/app/api/_lib/respond'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ key: string }> }

export async function GET(_request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const key = profileKeyParam((await ctx.params).key)
        const { code, version } = parseProfileKey(key)!
        const model = code.slice(code.indexOf('.') + 1)
        return attachment(await exportProfile(key), `${model}@${version}.json`, 'application/json; charset=utf-8')
    })
}