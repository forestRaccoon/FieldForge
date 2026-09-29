'use client'

import { Download, Upload, X, Loader2 } from 'lucide-react'
import { useProjectStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { useDeviceParameters } from '@lib/hooks'
import { cn } from '@lib/utils'
import type { SectionName } from '@core/device'

// =============================================================================
// ТИПЫ
// =============================================================================

interface ParameterToolbarProps {
    deviceId: string
    section: SectionName
}

// =============================================================================
// ХЕЛПЕР
// =============================================================================

/**
 * Возвращает правки устройства, отфильтрованные по секции.
 * Используется и в селекторе (для счётчика), и в обработчиках
 * (для записи / очистки).
 */
function getEditedInSection(
    deviceId: string,
    section: SectionName
): Record<string, number> {
    const state = useProjectStore.getState()
    const edits = state.editedValues[deviceId]
    if (!edits) return {}

    const project = state.project
    const device = project?.devices.find((d) => d.id === deviceId)
    if (!device || device.status !== 'identified') return {}

    const profile = state.profiles[device.profileRef]
    if (!profile) return {}

    const paramKeys = new Set(profile[section].parameters.map((p) => p.key))

    const result: Record<string, number> = {}
    for (const [k, v] of Object.entries(edits)) {
        if (paramKeys.has(k)) result[k] = v
    }
    return result
}

// =============================================================================
// КОМПОНЕНТ
// =============================================================================

export function ParameterToolbar({
                                     deviceId,
                                     section,
                                 }: ParameterToolbarProps) {
    const { t } = useTranslation()

    // Селектор возвращает ЧИСЛО — примитив.
    // React может сравнить числа через === и не зацикливается.
    const editedCount = useProjectStore((s) => {
        const edits = s.editedValues[deviceId]
        if (!edits) return 0

        const project = s.project
        const device = project?.devices.find((d) => d.id === deviceId)
        if (!device || device.status !== 'identified') return 0

        const profile = s.profiles[device.profileRef]
        if (!profile) return 0

        const paramKeys = new Set(profile[section].parameters.map((p) => p.key))

        let count = 0
        for (const k of Object.keys(edits)) {
            if (paramKeys.has(k)) count++
        }
        return count
    })

    const clearEditedValue = useProjectStore((s) => s.clearEditedValue)
    const { read, write, reading, writing } = useDeviceParameters(deviceId)

    const isMonitoring = section === 'monitoring'

    // ===========================================================================
    // ДЕЙСТВИЯ
    // ===========================================================================

    function handleWrite() {
        // Берём актуальные правки секции в момент клика — не из селектора
        const toWrite = getEditedInSection(deviceId, section)
        if (Object.keys(toWrite).length === 0) return
        void write(toWrite)
    }

    function handleClearEdits() {
        const toClear = getEditedInSection(deviceId, section)
        for (const key of Object.keys(toClear)) {
            clearEditedValue(deviceId, key)
        }
    }

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    return (
        <div className="flex items-center gap-2 px-4 py-2 border-b bg-card/50">
            <Button
                variant="outline"
                size="sm"
                onClick={() => void read(undefined, section)}
                disabled={reading}
            >
                {reading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                    <Download className="h-3.5 w-3.5" />
                )}
                {t('device.readAll')}
            </Button>

            {!isMonitoring && (
                <>
                    <Button
                        size="sm"
                        onClick={handleWrite}
                        disabled={writing || editedCount === 0}
                        className={cn(
                            editedCount > 0 &&
                            'bg-status-warning hover:bg-status-warning/90 text-background'
                        )}
                    >
                        {writing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <Upload className="h-3.5 w-3.5" />
                        )}
                        {editedCount > 0
                            ? t('device.writeChanges', { count: editedCount })
                            : t('device.write')}
                    </Button>

                    {editedCount > 0 && (
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={handleClearEdits}
                            title={t('parameter.cancelAll')}
                        >
                            <X className="h-3.5 w-3.5" />
                            {t('parameter.cancel')}
                        </Button>
                    )}
                </>
            )}
        </div>
    )
}