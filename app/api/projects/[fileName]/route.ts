import { NextResponse } from 'next/server'
import {
    loadProjectForEditing,
    deleteProject,
    exists,
} from '@core/projects'
import { ok, errors, withErrorHandling } from '@/app/api/_lib/respond'

// =============================================================================
// GET — загрузить проект с резолвом профилей
// =============================================================================

/**
 * Возвращает проект вместе со всеми используемыми профилями.
 *
 * Ответ:
 *   {
 *     project: Project,
 *     profiles: { "veda-mc.vf-101@1.0.0": Profile, ... }
 *   }
 *
 * Возможные ошибки:
 *   - 404 not-found       — файл проекта не найден
 *   - 400 bad-request     — битый JSON или не прошёл валидацию
 *   - 409 conflict        — отсутствуют нужные профили в каталоге
 *   - 500 internal-error  — ошибка чтения файла
 */
export async function GET(
    request: Request,
    { params }: { params: Promise<{ fileName: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { fileName } = await params
        const decoded = decodeURIComponent(fileName)

        const result = await loadProjectForEditing(decoded)

        if (!result.ok) {
            switch (result.error.type) {
                case 'not-found':
                    return errors.notFound(result.error.message)

                case 'invalid-json':
                case 'schema':
                    return errors.badRequest(result.error.message, result.error.details)

                case 'missing-profile':
                    return errors.conflict(result.error.message, {
                        missingProfiles: result.error.missingProfiles,
                    })

                case 'read-error':
                    return errors.internal(result.error.message)
            }
        }

        return ok(result.resolved)
    })
}

// =============================================================================
// DELETE — удалить проект
// =============================================================================

/**
 * Удаляет файл проекта.
 *
 * Возможные ошибки:
 *   - 404 not-found — проекта с таким именем нет
 */
export async function DELETE(
    request: Request,
    { params }: { params: Promise<{ fileName: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { fileName } = await params
        const decoded = decodeURIComponent(fileName)

        const fileExists = await exists(decoded)
        if (!fileExists) {
            return errors.notFound(`Проект не найден: ${decoded}`)
        }

        const deleted = await deleteProject(decoded)
        if (!deleted) {
            return errors.notFound(`Проект не найден: ${decoded}`)
        }

        return ok({ fileName: decoded, deleted: true })
    })
}