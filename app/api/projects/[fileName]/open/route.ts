import { NextResponse } from 'next/server'
import { loadProjectForEditing } from '@core/projects'
import { sessionRegistry } from '@/app/api/_lib/sessionRegistry'
import { ok, errors, withErrorHandling } from '@/app/api/_lib/respond'

export async function POST(
    request: Request,
    { params }: { params: Promise<{ fileName: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { fileName } = await params
        const decoded = decodeURIComponent(fileName)

        // Загружаем проект с резолвом профилей
        const result = await loadProjectForEditing(decoded)
        if (!result.ok) {
            switch (result.error.type) {
                case 'not-found':
                    return errors.notFound(result.error.message)
                case 'missing-profile':
                    return errors.conflict(result.error.message, {
                        missingProfiles: result.error.missingProfiles,
                    })
                default:
                    return errors.badRequest(result.error.message, result.error.details)
            }
        }

        // Открываем сессию
        const manager = await sessionRegistry.open(
            decoded,
            result.resolved.project,
            result.resolved.profiles
        )

        return ok({
            fileName: decoded,
            connectionState: manager.getConnectionState(),
            transportDescription: manager.getTransportDescription(),
            deviceCount: result.resolved.project.devices.length,
        })
    })
}