import { listNetworkInterfaces } from '@core/system/listNetworkInterfaces'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'

export const dynamic = 'force-dynamic'

export async function GET() {
    return withErrorHandling(async () => ok(listNetworkInterfaces()))
}