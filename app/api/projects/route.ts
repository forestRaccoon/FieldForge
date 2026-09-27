import { NextResponse } from 'next/server'
import { z } from 'zod'
import { listProjects, createProject, saveProjectWithMeta } from '@core/projects'
import { ok, created, errors, withErrorHandling } from '@/app/api/_lib/respond'

// =============================================================================
// GET — список проектов
// =============================================================================

/**
 * Возвращает список файлов проектов.
 * Содержимое не читается — только имена и метаданные файлов.
 */
export async function GET(): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const result = await listProjects()

        // Преобразуем в удобный для UI вид
        const projects = result.projects.map((file) => ({
            fileName: file.fileName,
        }))

        return ok({
            projects,
            errors: result.errors,
        })
    })
}

// =============================================================================
// POST — создание проекта
// =============================================================================

const CreateProjectBodySchema = z.object({
    name: z.string().min(1, 'Имя проекта не может быть пустым'),
    environment: z.discriminatedUnion('type', [
        z.object({
            type: z.literal('rtu'),
            rtu: z.object({
                port: z.string().min(1),
                baudRate: z.number().int().positive(),
                dataBits: z.union([z.literal(7), z.literal(8)]),
                parity: z.enum(['none', 'even', 'odd']),
                stopBits: z.union([z.literal(1), z.literal(2)]),
                timeout: z.number().int().positive(),
                retries: z.number().int().nonnegative(),
                interFrameDelay: z.number().int().nonnegative().optional().default(0),
            }),
        }),
        z.object({
            type: z.literal('tcp'),
            tcp: z.object({
                network: z.string().min(1),
                interfaceName: z.string().min(1),
                port: z.number().int().min(1).max(65535).default(502),
                unitId: z.number().int().min(1).max(247).default(1),
                timeout: z.number().int().positive(),
                concurrency: z.number().int().positive(),
            }),
        }),
    ]),
    /** Сохранить сразу или только создать в памяти. */
    saveImmediately: z.boolean().optional().default(true),
})

export async function POST(request: Request): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const body = await request.json()
        const input = CreateProjectBodySchema.parse(body)

        // Проверяем, что проект с таким именем ещё не существует
        const existing = await listProjects()
        const fileName = input.name // упрощение — потом санитизируем
        const duplicate = existing.projects.some((f) => f.fileName === fileName)
        if (duplicate) {
            return errors.conflict(`Проект с именем "${input.name}" уже существует`)
        }

        // Создаём проект в памяти
        const project = createProject(input.name, input.environment as never)

        // При желании — сразу сохраняем
        if (input.saveImmediately) {
            const savedFileName = await saveProjectWithMeta(project)
            return created({
                project: { ...project, meta: { ...project.meta, name: savedFileName } },
                fileName: savedFileName,
            })
        }

        return created({ project, fileName: null })
    })
}