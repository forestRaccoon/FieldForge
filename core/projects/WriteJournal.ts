import fs from 'node:fs/promises'
import path from 'node:path'
import { getProjectsDir } from '@core/config/paths'
import type { ErrorPayload, ParameterValue } from '@core/models'
import { createLogger } from '@core/utils/logger'

// =============================================================================
// ЖУРНАЛ ЗАПИСИ: data/projects/journal/<projectId>.jsonl — строка на параметр
// =============================================================================
//
// По projectId, как обложка: переименование проекта журнал не теряет. Только дописывается:
// это история наладки для акта, правка проекта и отмена её не меняют.

const log = createLogger('journal')
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Последние записи для акта: длинная наладка не должна раздувать ответ. */
// shortcut: файл журнала не обрезается и читается целиком; ротация — если он дорастёт до десятков МБ
const READ_LIMIT = 5000

export interface WriteJournalEntry {
    at: string
    deviceId: string
    /** Имя устройства в момент записи. */
    device: string
    key: string
    value: ParameterValue
    /** Значение на устройстве до записи (если было прочитано). */
    before?: ParameterValue
    ok: boolean
    error?: Pick<ErrorPayload, 'code' | 'message' | 'params'>
}

function journalPath(projectId: string): string | null {
    return UUID_RE.test(projectId) ? path.join(getProjectsDir(), 'journal', `${projectId}.jsonl`) : null
}

/** Ошибка журнала не ломает запись в устройство — только в лог. */
export async function appendWriteJournal(projectId: string, entries: WriteJournalEntry[]): Promise<void> {
    const file = journalPath(projectId)
    if (!file || entries.length === 0) return
    try {
        await fs.mkdir(path.dirname(file), { recursive: true })
        await fs.appendFile(file, entries.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf-8')
    } catch (e) {
        log.warn(`Журнал записи ${projectId}: ${(e as Error).message}`)
    }
}

/** Новые в конце; битые строки (оборванная запись) пропускаются. */
export async function readWriteJournal(projectId: string): Promise<WriteJournalEntry[]> {
    const file = journalPath(projectId)
    if (!file) return []
    let text: string
    try {
        text = await fs.readFile(file, 'utf-8')
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
        throw e
    }
    const out: WriteJournalEntry[] = []
    for (const line of text.split('\n').slice(-READ_LIMIT - 1)) {
        if (!line.trim()) continue
        try {
            out.push(JSON.parse(line) as WriteJournalEntry)
        } catch {
            // оборванная последняя строка после сбоя питания
        }
    }
    return out.slice(-READ_LIMIT)
}
