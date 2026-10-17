import {
    formatParameterAddress,
    getParameterDefault,
    isWritable,
    type AddressFormat,
    type ErrorPayload,
    type ParameterValue,
    type ProfileParameter,
    type ProtocolFamily,
    type SectionName,
} from '@core/models'
import type { LiveValue } from '@core/runtime/types'
import type { SentValue } from '@lib/stores'

// =============================================================================
// ИСТОЧНИК ЗНАЧЕНИЯ ЯЧЕЙКИ
// =============================================================================

/**
 * edited  — правка, ещё не записана;
 * read    — прочитано в этой сессии;
 * sent    — отправлено (access "w": прочитать нельзя);
 * stored  — сохранено в проекте (только configuration);
 * default — значение по умолчанию из профиля (только записываемые);
 * error   — чтение не удалось, значения нет;
 * empty   — данных нет.
 */
export type CellSource = 'edited' | 'read' | 'sent' | 'stored' | 'default' | 'error' | 'empty'

export interface CellView {
    source: CellSource
    value: ParameterValue | undefined
    /** Значение на устройстве (для правки). */
    deviceValue?: ParameterValue
    live?: LiveValue
    error?: ErrorPayload
}

/**
 * Состояние всех ячеек устройства — один раз на таблицу, а не по подписке на каждую ячейку:
 * на профилях в тысячу параметров подписки ячеек пересчитывались на каждое пришедшее значение.
 */
export interface DeviceCells {
    edits?: Record<string, ParameterValue>
    values?: Record<string, LiveValue>
    sent?: Record<string, SentValue>
    errors?: Record<string, ErrorPayload>
    stored?: Record<string, ParameterValue>
    running: boolean
}

/** Значения одной ячейки: у неизменившихся строк те же объекты — memo строки их не перерисовывает. */
export function cellState(cells: DeviceCells, key: string): Omit<CellInputs, 'section'> & { running: boolean } {
    return {
        edit: cells.edits?.[key],
        live: cells.values?.[key],
        sent: cells.sent?.[key],
        error: cells.errors?.[key],
        stored: cells.stored?.[key],
        running: cells.running,
    }
}

export interface CellInputs {
    section: SectionName
    edit: ParameterValue | undefined
    live: LiveValue | undefined
    sent: SentValue | undefined
    stored: ParameterValue | undefined
    error: ErrorPayload | undefined
}

export function resolveCell(p: ProfileParameter, i: CellInputs): CellView {
    if (i.edit !== undefined) return { source: 'edited', value: i.edit, deviceValue: i.live?.value, live: i.live, error: i.error }
    if (i.live) return { source: 'read', value: i.live.value, live: i.live, error: i.error }
    if (i.sent) return { source: 'sent', value: i.sent.value }
    if (i.error) return { source: 'error', value: undefined, error: i.error }
    if (i.section === 'configuration' && i.stored !== undefined) return { source: 'stored', value: i.stored }
    if (isWritable(p)) {
        const d = getParameterDefault(p)
        if (d !== undefined) return { source: 'default', value: d }
    }
    return { source: 'empty', value: undefined }
}

// =============================================================================
// ПОИСК
// =============================================================================

/** query — уже в нижнем регистре и без пробелов по краям. */
export function matchesQuery(
    p: ProfileParameter,
    query: string,
    family: ProtocolFamily,
    format: AddressFormat
): boolean {
    const texts = [p.key, p.name.ru, p.name.en, p.description?.ru, p.description?.en]
    if (texts.some((x) => x?.toLowerCase().includes(query))) return true

    const address = formatParameterAddress(p.address, family, format)?.toLowerCase()
    if (address?.includes(query)) return true
    // Hex-запрос ищем в hex-записи независимо от выбранного формата
    if (query.startsWith('0x') && format !== 'hex') {
        const hex = formatParameterAddress(p.address, family, 'hex')?.toLowerCase()
        if (hex?.includes(query)) return true
    }
    return false
}