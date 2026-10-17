import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { AppError, SemverSchema, compareSemver } from '@core/models'
import { getDeviceDir } from '@core/config/paths'
import { saveStream } from '@core/system/archive'
import { createLogger } from '@core/utils/logger'

const log = createLogger('Manuals')

// =============================================================================
// РУКОВОДСТВА (PDF) К МОДЕЛЯМ: profiles/<вендор>/<модель>/_manuals/<id>.pdf + index.json
// =============================================================================
//
// Рядом с профилями: уходят в архив каталога и удаляются вместе с моделью.
// Руководство относится к диапазону версий профиля [fromVersion, toVersion]; границы не заданы — без ограничения.

export const MAX_MANUAL_SIZE = 200 * 1024 * 1024

const ManualSchema = z
    .object({
        id: z.string().uuid(),
        title: z.string().trim().max(200).default(''),
        fileName: z.string().min(1).max(255),
        size: z.number().int().nonnegative(),
        uploadedAt: z.string(),
        fromVersion: SemverSchema.nullable().default(null),
        toVersion: SemverSchema.nullable().default(null),
    })
    .strict()
export type Manual = z.infer<typeof ManualSchema>

export const ManualIndexSchema = z.object({ manuals: z.array(ManualSchema).default([]) }).strict()

export const ManualMetaSchema = z
    .object({
        title: z.string().trim().max(200).optional(),
        fromVersion: SemverSchema.nullable().optional(),
        toVersion: SemverSchema.nullable().optional(),
    })
    .strict()
    .refine((m) => !m.fromVersion || !m.toVersion || compareSemver(m.fromVersion, m.toVersion) <= 0, {
        message: 'Начальная версия больше конечной',
    })
export type ManualMeta = z.infer<typeof ManualMetaSchema>

export const MANUALS_DIR = '_manuals'

function modelDir(code: string): string {
    return path.join(getDeviceDir(code), MANUALS_DIR)
}

export function getManualFilePath(code: string, id: string): string {
    if (!z.string().uuid().safeParse(id).success) throw new AppError('bad-request', 'Некорректный id руководства')
    return path.join(modelDir(code), `${id}.pdf`)
}

// --- индекс: изменения по одному на модель, запись атомарная ---------------

const locks = new Map<string, Promise<unknown>>()

function withLock<T>(code: string, fn: () => Promise<T>): Promise<T> {
    const prev = locks.get(code) ?? Promise.resolve()
    const run = prev.then(fn, fn)
    locks.set(code, run.catch(() => undefined))
    return run
}

async function readIndex(code: string): Promise<Manual[]> {
    try {
        return ManualIndexSchema.parse(JSON.parse(await fs.readFile(path.join(modelDir(code), 'index.json'), 'utf-8'))).manuals
    } catch {
        return []
    }
}

async function writeIndex(code: string, manuals: Manual[]): Promise<void> {
    const dir = modelDir(code)
    await fs.mkdir(dir, { recursive: true })
    const file = path.join(dir, 'index.json')
    await fs.writeFile(`${file}.tmp`, JSON.stringify({ manuals }, null, 4))
    await fs.rename(`${file}.tmp`, file)
}

/** Новые сверху. */
export async function listManuals(code: string): Promise<Manual[]> {
    return (await readIndex(code)).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))
}

// --- запись файла ------------------------------------------------------------

/** Сигнатура %PDF- в начале файла. */
export async function isPdfFile(filePath: string): Promise<boolean> {
    const fh = await fs.open(filePath, 'r')
    try {
        const { buffer, bytesRead } = await fh.read(Buffer.alloc(5), 0, 5, 0)
        return bytesRead === 5 && buffer.toString('latin1') === '%PDF-'
    } finally {
        await fh.close()
    }
}

/**
 * Поток тела запроса → файл. Проверяет сигнатуру PDF и предел размера, при ошибке файл удаляется.
 * Пишем во временный файл: прежнее руководство не теряется, пока новое не принято целиком.
 */
async function receivePdf(body: ReadableStream<Uint8Array> | null, target: string): Promise<number> {
    const tmp = `${target}.tmp`
    const size = await saveStream(body, tmp, MAX_MANUAL_SIZE)
    if (!(await isPdfFile(tmp))) {
        await fs.unlink(tmp).catch(() => undefined)
        throw new AppError('bad-request', 'Файл не является PDF')
    }
    await fs.rename(tmp, target)
    return size
}

function cleanFileName(name: string): string {
    const base = path.basename(name.replace(/\\/g, '/')).replace(/[\u0000-\u001f"]/g, '').trim()
    return base ? (base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`) : 'manual.pdf'
}

export async function addManual(
    code: string,
    body: ReadableStream<Uint8Array> | null,
    fileName: string,
    meta: ManualMeta
): Promise<Manual> {
    const id = randomUUID()
    const size = await receivePdf(body, getManualFilePath(code, id))
    return withLock(code, async () => {
        const manual: Manual = {
            id,
            title: meta.title ?? '',
            fileName: cleanFileName(fileName),
            size,
            uploadedAt: new Date().toISOString(),
            fromVersion: meta.fromVersion ?? null,
            toVersion: meta.toVersion ?? null,
        }
        await writeIndex(code, [...(await readIndex(code)), manual])
        log.info(`Руководство ${manual.fileName} (${(size / 1024 / 1024).toFixed(1)} МБ) → ${code}`)
        return manual
    })
}

/** Новый файл того же руководства: диапазон версий и название сохраняются. */
export async function replaceManualFile(
    code: string,
    id: string,
    body: ReadableStream<Uint8Array> | null,
    fileName: string
): Promise<Manual> {
    if (!(await readIndex(code)).some((m) => m.id === id)) throw new AppError('not-found', 'Руководство не найдено')
    const size = await receivePdf(body, getManualFilePath(code, id))
    return updateEntry(code, id, (m) => ({ ...m, fileName: cleanFileName(fileName), size, uploadedAt: new Date().toISOString() }))
}

export function updateManualMeta(code: string, id: string, meta: ManualMeta): Promise<Manual> {
    return updateEntry(code, id, (m) => {
        const next = { ...m, ...Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== undefined)) }
        if (next.fromVersion && next.toVersion && compareSemver(next.fromVersion, next.toVersion) > 0) {
            throw new AppError('bad-request', 'Начальная версия больше конечной')
        }
        return next
    })
}

function updateEntry(code: string, id: string, fn: (m: Manual) => Manual): Promise<Manual> {
    return withLock(code, async () => {
        const manuals = await readIndex(code)
        const index = manuals.findIndex((m) => m.id === id)
        if (index < 0) throw new AppError('not-found', 'Руководство не найдено')
        manuals[index] = fn(manuals[index])
        await writeIndex(code, manuals)
        return manuals[index]
    })
}

export function deleteManual(code: string, id: string): Promise<void> {
    return withLock(code, async () => {
        const manuals = await readIndex(code)
        if (!manuals.some((m) => m.id === id)) throw new AppError('not-found', 'Руководство не найдено')
        await writeIndex(code, manuals.filter((m) => m.id !== id))
        await fs.unlink(getManualFilePath(code, id)).catch(() => undefined)
    })
}

export async function getManual(code: string, id: string): Promise<Manual> {
    const manual = (await readIndex(code)).find((m) => m.id === id)
    if (!manual) throw new AppError('not-found', 'Руководство не найдено')
    return manual
}

/** Импорт из архива: файл переносится на место (rename), запись индекса с тем же id заменяется. */
export function importManual(code: string, manual: Manual, sourcePath: string): Promise<void> {
    return withLock(code, async () => {
        const target = getManualFilePath(code, manual.id)
        await fs.mkdir(path.dirname(target), { recursive: true })
        await fs.rename(sourcePath, target)
        await writeIndex(code, [...(await readIndex(code)).filter((m) => m.id !== manual.id), manual])
    })
}
