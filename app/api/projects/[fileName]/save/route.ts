import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ProjectSchema } from '@core/models'
import { saveProjectWithMeta, exists } from '@core/projects'
import { ok, errors, withErrorHandling } from '@/app/api/_lib/respond'

const SaveBodySchema = z.object({
    project: ProjectSchema,
    /** Имя файла, под которым проект был сохранён ранее (если был). */
    previousFileName: z.string().nullable().optional(),
})

export async function PUT(
    request: Request,
    { params }: { params: Promise<{ fileName: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { fileName } = await params
        const decoded = decodeURIComponent(fileName)

        const body = await request.json()
        const input = SaveBodySchema.parse(body)

        // Проверка: если это «сохранить как» под другое имя — проверить, что
        // такого файла ещё нет
        const targetFileName = input.project.meta.name
        if (
            targetFileName !== decoded &&
            (await exists(targetFileName))
        ) {
            return errors.conflict(
                `Проект с именем "${targetFileName}" уже существует`
            )
        }

        const savedFileName = await saveProjectWithMeta(input.project, {
            previousFileName: input.previousFileName ?? decoded,
        })

        return ok({
            fileName: savedFileName,
            modifiedAt: new Date().toISOString(),
        })
    })
}