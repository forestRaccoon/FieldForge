import { getProjectsDir } from '@core/config/paths'
import { packDirectory, makeArchiveFileName } from '@core/system/archive'
import { createLogger } from '@core/utils/logger'

const log = createLogger('exportProjects')

export async function GET(): Promise<Response> {
    try {
        const buffer = packDirectory({
            sourceDir: getProjectsDir(),
            rootFolder: 'projects',
            archiveName: 'projects',
        })

        const fileName = makeArchiveFileName('projects')

        return new Response(new Uint8Array(buffer), {
            status: 200,
            headers: {
                'Content-Type': 'application/zip',
                'Content-Disposition': `attachment; filename="${fileName}"`,
                'Content-Length': String(buffer.length),
            },
        })
    } catch (e) {
        log.error('Ошибка экспорта проектов', e)
        return new Response(
            JSON.stringify({
                ok: false,
                error: { type: 'export-failed', message: (e as Error).message },
            }),
            { status: 500, headers: { 'Content-Type': 'application/json' } }
        )
    }
}