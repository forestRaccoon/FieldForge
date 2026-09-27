import { getProfilesDir } from '@core/config/paths'
import { packDirectory, makeArchiveFileName } from '@core/system/archive'
import { createLogger } from '@core/utils/logger'

const log = createLogger('exportProfiles')

export async function GET(): Promise<Response> {
    try {
        const buffer = packDirectory({
            sourceDir: getProfilesDir(),
            rootFolder: 'profiles',
            archiveName: 'profiles',
        })

        const fileName = makeArchiveFileName('profiles')

        return new Response(new Uint8Array(buffer), {
            status: 200,
            headers: {
                'Content-Type': 'application/zip',
                'Content-Disposition': `attachment; filename="${fileName}"`,
                'Content-Length': String(buffer.length),
            },
        })
    } catch (e) {
        log.error('Ошибка экспорта профилей', e)
        return new Response(
            JSON.stringify({
                ok: false,
                error: { type: 'export-failed', message: (e as Error).message },
            }),
            { status: 500, headers: { 'Content-Type': 'application/json' } }
        )
    }
}