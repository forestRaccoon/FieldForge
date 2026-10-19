import type { AttachedDevice, ProjectEnvironment } from '@core/models'

function same(a: unknown, b: unknown): boolean {
    return JSON.stringify(a) === JSON.stringify(b)
}

export interface EnvironmentDiff {
    /** Нужно пересоздать канал (порт, скорость, подсеть...). */
    linkChanged: boolean
    /** Таймауты, повторы, периоды — применяются без переоткрытия. */
    protocolChanged: boolean
}

export function diffEnvironment(prev: ProjectEnvironment, next: ProjectEnvironment): EnvironmentDiff {
    return {
        linkChanged: prev.kind !== next.kind || !same(prev.link, next.link),
        // Настройки сканирования (параллельные проверки, повторы) драйвер берёт из своего env — тоже передаются
        protocolChanged: !same(prev.protocol, next.protocol) || !same(prev.scan, next.scan),
    }
}

export interface DeviceDiff {
    added: AttachedDevice[]
    removed: string[]
    /** Профиль или overrides изменились — устройство пересоздаётся, значения сбрасываются. */
    rebuilt: AttachedDevice[]
    /** Имя, заметки, адрес, enabled, положение, сохранённые значения — обновление на месте. */
    updated: AttachedDevice[]
}

export function diffDevices(prev: AttachedDevice[], next: AttachedDevice[]): DeviceDiff {
    const prevById = new Map(prev.map((d) => [d.id, d]))
    const nextIds = new Set(next.map((d) => d.id))
    const diff: DeviceDiff = { added: [], removed: [], rebuilt: [], updated: [] }

    for (const d of prev) if (!nextIds.has(d.id)) diff.removed.push(d.id)

    for (const d of next) {
        const old = prevById.get(d.id)
        if (!old) diff.added.push(d)
        else if (old.profileRef !== d.profileRef || !same(old.overrides, d.overrides)) {
            diff.rebuilt.push(d)
        } else if (!same(old, d)) {
            diff.updated.push(d)
        }
    }
    return diff
}