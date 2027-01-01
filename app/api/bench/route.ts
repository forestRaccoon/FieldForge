import { benchRegistry } from '@core/bench'
import { created, withErrorHandling } from '@/app/api/_lib/respond'
import { readObject } from '@/app/api/_lib/bench'

/** Новое подключение стенда: клиент { role: 'client', link, timeoutMs?, retries?, polls? } или сервер { role: 'server', link, polls?, devices? }. */
export async function POST(request: Request) {
    return withErrorHandling(async () => created({ session: await benchRegistry.create(await readObject(request)) }))
}
