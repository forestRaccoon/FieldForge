import { projectRuntimes } from '@core/runtime'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { projectIdOf } from '@/app/api/_lib/runtime'

/** Закрыть проект вкладки; другие открытые проекты не трогаются. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        await projectRuntimes.close(projectIdOf(request))
        return ok({ closed: true })
    })
}
