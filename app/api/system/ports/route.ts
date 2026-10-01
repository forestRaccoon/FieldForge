import { listComPorts } from '@core/system/listComPorts'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'

export const dynamic = 'force-dynamic'

export async function GET() {
    return withErrorHandling(async () => ok(await listComPorts()))
}