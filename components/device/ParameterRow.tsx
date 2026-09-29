'use client'

import type { ProfileParameter } from '@core/models'
import { useProjectStore, useUIStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { ParameterCell } from './ParameterCell'

// =============================================================================
// ТИПЫ
// =============================================================================

interface ParameterRowProps {
    deviceId: string
    parameter: ProfileParameter
}

// =============================================================================
// ФОРМАТИРОВАНИЕ АДРЕСА
// =============================================================================

function formatAddress(address: number, format: 'dec' | 'hex'): string {
    if (format === 'hex') {
        return `0x${address.toString(16).toUpperCase()}`
    }
    return String(address)
}

// =============================================================================
// КОМПОНЕНТ
// =============================================================================

export function ParameterRow({ deviceId, parameter }: ParameterRowProps) {
    const { locale } = useTranslation()
    const device = useProjectStore((s) =>
        s.project?.devices.find((d) => d.id === deviceId)
    )
    const editedValue = useProjectStore(
        (s) => s.editedValues[deviceId]?.[parameter.key]
    )
    const addressFormat = useUIStore((s) => s.addressFormat)

    if (!device || device.status !== 'identified') return null

    const readValue = device.values[parameter.key]
    const addressText = formatAddress(parameter.address, addressFormat)

    return (
        <div className="grid grid-cols-[auto_auto_1fr_180px] items-center gap-3 px-4 py-1.5 border-b border-border/40 last:border-b-0 hover:bg-accent/20">
            {/* Номер параметра */}
            <span className="font-mono text-xs text-muted-foreground shrink-0 min-w-[3.5rem]">
        {parameter.key}
      </span>

            {/* Адрес */}
            <span
                className="font-mono text-xs text-muted-foreground/70 shrink-0 min-w-[4.5rem]"
                title={`${parameter.address} (dec) / 0x${parameter.address.toString(16).toUpperCase()} (hex)`}
            >
        {addressText}
      </span>

            {/* Имя и описание */}
            <div className="min-w-0">
                <div className="text-sm truncate" title={parameter.name[locale]}>
                    {parameter.name[locale]}
                </div>
                {parameter.description && (
                    <div className="text-xs text-muted-foreground truncate">
                        {parameter.description[locale]}
                    </div>
                )}
            </div>

            {/* Значение */}
            <ParameterCell
                deviceId={deviceId}
                parameter={parameter}
                readValue={readValue}
                editedValue={editedValue}
            />
        </div>
    )
}