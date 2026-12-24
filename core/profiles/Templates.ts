import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
    AppError,
    SemverSchema,
    isConnectionParameter,
    makeProfileKey,
    type ParameterValue,
    type Profile,
} from '@core/models'
import { getDeviceDir } from '@core/config/paths'
import { isDefaultValue, validateValue } from '@core/values'
import { createLogger } from '@core/utils/logger'

const log = createLogger('Templates')

// =============================================================================
// ШАБЛОНЫ КОНФИГУРАЦИИ: profiles/<вендор>/<модель>/_templates/<id>.json
// =============================================================================
//
// Готовая настройка устройства под своим именем: только раздел configuration и только значения,
// отличающиеся от значений по умолчанию профиля. Не зависит от проекта; привязан к версии профиля,
// но применяется и к другим версиям той же модели (совпадающие параметры).
// Лежит в папке модели: уходит в архив каталога и удаляется вместе с моделью.

export const TEMPLATES_DIR = '_templates'

export const TemplateSchema = z
    .object({
        id: z.string().uuid(),
        name: z.string().trim().min(1).max(100),
        description: z.string().trim().max(1000).default(''),
        /** Версия профиля, с которой снят шаблон. */
        profileVersion: SemverSchema,
        createdAt: z.string(),
        updatedAt: z.string(),
        /** Ключ параметра configuration → значение в инженерных единицах. */
        values: z.record(z.string().min(1).max(64), z.union([z.number().finite(), z.string()])),
    })
    .strict()
export type ConfigTemplate = z.infer<typeof TemplateSchema>

/** Файл экспорта: шаблон и модель, к которой он относится. */
export const TemplateFileSchema = z
    .object({
        format: z.literal('fieldforge-template'),
        profileCode: z.string().min(1),
        template: TemplateSchema,
    })
    .strict()
export type TemplateFile = z.infer<typeof TemplateFileSchema>

export const TemplateInputSchema = z
    .object({
        name: z.string().trim().min(1).max(100),
        description: z.string().trim().max(1000).default(''),
        profileVersion: SemverSchema,
        values: z.record(z.string().min(1).max(64), z.union([z.number().finite(), z.string()])),
        /** Шаблон с таким именем уже есть — заменить его. */
        overwrite: z.boolean().default(false),
    })
    .strict()

export const TemplateMetaSchema = z
    .object({ name: z.string().trim().min(1).max(100).optional(), description: z.string().trim().max(1000).optional() })
    .strict()

function templatesDir(code: string): string {
    return path.join(getDeviceDir(code), TEMPLATES_DIR)
}

function templatePath(code: string, id: string): string {
    if (!z.string().uuid().safeParse(id).success) throw new AppError('bad-request', 'Некорректный id шаблона')
    return path.join(templatesDir(code), `${id}.json`)
}

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase()

/**
 * Значения для шаблона: только configuration, без значений по умолчанию, допустимые для профиля.
 * Недопустимые — ошибка с перечнем: шаблон не должен молча терять настройки.
 */
export function cleanTemplateValues(profile: Profile, values: Record<string, ParameterValue>): Record<string, ParameterValue> {
    const out: Record<string, ParameterValue> = {}
    const invalid: string[] = []
    for (const p of profile.configuration.parameters) {
        if (isConnectionParameter(p)) continue // адрес, скорость, сеть у каждого устройства свои
        if (p.action) continue // команда (сброс к заводским, автонастройка): запись шаблона повторила бы её
        const value = values[p.key]
        if (value === undefined || isDefaultValue(p, value)) continue
        if (validateValue(p, value)) invalid.push(p.key)
        else out[p.key] = value
    }
    if (invalid.length > 0) {
        throw new AppError('bad-request', `Недопустимые значения: ${invalid.slice(0, 10).join(', ')}`, { keys: invalid.join(', ') })
    }
    return out
}

// --- изменения по одному на модель: имя проверяется и пишется без гонок --------

const locks = new Map<string, Promise<unknown>>()

function withLock<T>(code: string, fn: () => Promise<T>): Promise<T> {
    const prev = locks.get(code) ?? Promise.resolve()
    const run = prev.then(fn, fn)
    locks.set(code, run.catch(() => undefined))
    return run
}

async function writeTemplate(code: string, t: ConfigTemplate): Promise<void> {
    const file = templatePath(code, t.id)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(`${file}.tmp`, JSON.stringify(t, null, 4))
    await fs.rename(`${file}.tmp`, file)
}

/** По имени, без учёта регистра. Повреждённые файлы пропускаются. */
export async function listTemplates(code: string): Promise<ConfigTemplate[]> {
    let names: string[]
    try {
        names = await fs.readdir(templatesDir(code))
    } catch {
        return []
    }
    const out: ConfigTemplate[] = []
    for (const name of names) {
        if (!/^[0-9a-f-]{36}\.json$/.test(name)) continue
        try {
            out.push(TemplateSchema.parse(JSON.parse(await fs.readFile(path.join(templatesDir(code), name), 'utf-8'))))
        } catch (e) {
            log.warn(`Шаблон ${code}/${name} пропущен: ${(e as Error).message}`)
        }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name))
}

export async function getTemplate(code: string, id: string): Promise<ConfigTemplate> {
    try {
        return TemplateSchema.parse(JSON.parse(await fs.readFile(templatePath(code, id), 'utf-8')))
    } catch (e) {
        if (e instanceof AppError) throw e
        throw new AppError('not-found', 'Шаблон не найден')
    }
}

function nameTaken(name: string, existing: ConfigTemplate): AppError {
    return new AppError('conflict', `Шаблон «${name}» уже есть`, { reason: 'template-exists', id: existing.id })
}

/**
 * Новый шаблон. Имя занято — conflict (reason template-exists), с overwrite — заменяется
 * существующий: его id и дата создания сохраняются.
 */
export async function saveTemplate(code: string, profile: Profile, input: z.input<typeof TemplateInputSchema>): Promise<ConfigTemplate> {
    const data = TemplateInputSchema.parse(input)
    const values = cleanTemplateValues(profile, data.values)
    return withLock(code, async () => {
        const existing = (await listTemplates(code)).find((t) => sameName(t.name, data.name))
        if (existing && !data.overwrite) throw nameTaken(data.name, existing)
        const now = new Date().toISOString()
        const template: ConfigTemplate = {
            id: existing?.id ?? randomUUID(),
            name: data.name,
            description: data.description,
            profileVersion: data.profileVersion,
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
            values,
        }
        await writeTemplate(code, template)
        log.info(`Шаблон «${template.name}» (${Object.keys(values).length} пар.) → ${makeProfileKey(code, data.profileVersion)}`)
        return template
    })
}

export async function updateTemplateMeta(code: string, id: string, meta: z.input<typeof TemplateMetaSchema>): Promise<ConfigTemplate> {
    const patch = TemplateMetaSchema.parse(meta)
    return withLock(code, async () => {
        const current = await getTemplate(code, id)
        if (patch.name !== undefined) {
            const other = (await listTemplates(code)).find((t) => t.id !== id && sameName(t.name, patch.name!))
            if (other) throw nameTaken(patch.name, other)
        }
        const next = { ...current, ...patch, updatedAt: new Date().toISOString() }
        await writeTemplate(code, next)
        return next
    })
}

export function deleteTemplate(code: string, id: string): Promise<void> {
    return withLock(code, async () => {
        await getTemplate(code, id)
        await fs.unlink(templatePath(code, id))
    })
}

/**
 * Импорт файла шаблона: версия профиля должна быть в каталоге (по ней проверяются значения).
 * Имя занято другим шаблоном — conflict, с overwrite тот заменяется; тот же id — перезапись.
 */
export async function importTemplate(code: string, profile: Profile, file: TemplateFile, overwrite: boolean): Promise<ConfigTemplate> {
    const t = file.template
    const values = cleanTemplateValues(profile, t.values)
    return withLock(code, async () => {
        const all = await listTemplates(code)
        const byName = all.find((x) => x.id !== t.id && sameName(x.name, t.name))
        const byId = all.find((x) => x.id === t.id)
        if ((byName || byId) && !overwrite) throw nameTaken(t.name, byName ?? byId!)
        if (byName) await fs.unlink(templatePath(code, byName.id)).catch(() => undefined)
        const template: ConfigTemplate = { ...t, values }
        await writeTemplate(code, template)
        return template
    })
}

/** Импорт архива каталога: шаблон из архива как есть; одноимённый шаблон с другим id заменяется. */
export function storeTemplate(code: string, template: ConfigTemplate, replaceId: string | null): Promise<void> {
    return withLock(code, async () => {
        if (replaceId && replaceId !== template.id) await fs.unlink(templatePath(code, replaceId)).catch(() => undefined)
        await writeTemplate(code, template)
    })
}

/** Файл экспорта шаблона. */
export function toTemplateFile(code: string, template: ConfigTemplate): TemplateFile {
    return { format: 'fieldforge-template', profileCode: code, template }
}
