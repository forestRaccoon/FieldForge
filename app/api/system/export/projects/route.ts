import { ensureDataDirs, getProjectsDir } from '@core/config/paths'
import { makeArchiveFileName, packDirectory } from '@core/system/archive'
import { attachment, withErrorHandling } from '@/app/api/_lib/respond'

export const dynamic = 'force-dynamic'

export async function GET() {
    return withErrorHandling(async () => {
        ensureDataDirs()
        const stream = packDirectory({ sourceDir: getProjectsDir(), rootFolder: 'projects', archiveName: 'projects' })
        return attachment(stream, makeArchiveFileName('projects'), 'application/zip')
    })
}