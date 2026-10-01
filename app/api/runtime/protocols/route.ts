import { listProtocols } from '@core/protocols/catalog'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'

/** Протоколы и их доступность: UI показывает нереализованные серыми. */
export async function GET() {
    return withErrorHandling(async () => ok({ protocols: listProtocols() }))
}