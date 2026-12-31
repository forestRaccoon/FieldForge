import {
    formatDeviceAddress,
    isConnectionParameter,
    type Locale,
    type ParameterValue,
    type Profile,
    type Project,
    type ProjectDevice,
    type ProjectEnvironment,
} from '@core/models'
import { formatValue, getUnit, localize, valuesEqual } from '@core/values'
import type { WriteJournalEntry } from '@core/projects/WriteJournal'

// =============================================================================
// АКТ ПНР: настроенные параметры устройств и их состояние по журналу записи
// =============================================================================

/**
 * written — записано (по журналу) и на устройстве не расходится; matches — совпадает с прочитанным,
 * в журнале записи нет; unwritten — правка не записана; differs — на устройстве другое значение;
 * unknown — не прочитано и не записывалось.
 */
export type ReportStatus = 'written' | 'matches' | 'unwritten' | 'differs' | 'unknown'

export interface ReportRow {
    key: string
    name: string
    value: string
    unit: string
    device: string | null
    status: ReportStatus
    /** Время последней успешной записи этого значения. */
    writtenAt: string | null
}

export interface ReportDevice {
    device: ProjectDevice
    profile: Profile | null
    env: ProjectEnvironment | null
    address: string
    rows: ReportRow[]
}

export interface ReportInput {
    project: Project
    lines: Map<string, string>
    profileOf: (deviceId: string) => Profile | null
    edits: Record<string, Record<string, ParameterValue>>
    live: Record<string, Record<string, { value: ParameterValue }>>
    journal: WriteJournalEntry[]
    locale: Locale
}

/** Параметры, настроенные в проекте (сохранённые отличия от заводских и правки), по порядку профиля. */
export function buildReport({ project, lines, profileOf, edits, live, journal, locale }: ReportInput): ReportDevice[] {
    // Последняя успешная запись значения: устройство → ключ → запись
    const lastOk = new Map<string, Map<string, WriteJournalEntry>>()
    for (const e of journal) {
        if (!e.ok) continue
        let byKey = lastOk.get(e.deviceId)
        if (!byKey) lastOk.set(e.deviceId, (byKey = new Map()))
        byKey.set(e.key, e)
    }

    return project.devices.map((device) => {
        const env = project.environments.find((e) => e.id === lines.get(device.id)) ?? null
        const profile = profileOf(device.id)
        const address = env && device.address ? formatDeviceAddress(device.address, env) : '—'
        if (!profile) return { device, profile, env, address, rows: [] }

        const deviceEdits = edits[device.id] ?? {}
        const configured = new Set([...Object.keys(device.values), ...Object.keys(deviceEdits)])
        const rows: ReportRow[] = []
        for (const p of profile.configuration.parameters) {
            if (!configured.has(p.key) || p.action || isConnectionParameter(p)) continue
            const edit = deviceEdits[p.key]
            const value = edit ?? device.values[p.key]
            if (value === undefined) continue
            const read = live[device.id]?.[p.key]?.value
            const written = lastOk.get(device.id)?.get(p.key)
            const writtenNow = written !== undefined && valuesEqual(p, written.value, value)
            const status: ReportStatus =
                edit !== undefined
                    ? 'unwritten'
                    : read !== undefined && !valuesEqual(p, read, value)
                      ? 'differs'
                      : writtenNow
                        ? 'written'
                        : read !== undefined
                          ? 'matches'
                          : 'unknown'
            rows.push({
                key: p.key,
                name: localize(p.name, locale),
                value: formatValue(p, value, locale).text,
                unit: getUnit(p, locale) ?? '',
                device: read !== undefined ? formatValue(p, read, locale).text : null,
                status,
                writtenAt: writtenNow ? written.at : null,
            })
        }
        return { device, profile, env, address, rows }
    })
}

/** CSV для Excel: «;» и BOM — русский Excel открывает по двойному щелчку с колонками и кириллицей. */
export function toCsv(table: string[][]): string {
    const cell = (s: string) => (/[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
    return '﻿' + table.map((row) => row.map(cell).join(';')).join('\r\n') + '\r\n'
}
