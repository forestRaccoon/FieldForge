'use client'

import type { ProfileParameter } from '@core/models'
import { useProjectStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { ParameterCell } from './ParameterCell'

interface ParameterRowProps {
    deviceId: string
    parameter: ProfileParameter
}

export function ParameterRow({ deviceId, parameter }: ParameterRowProps) {
    const { locale } = useTranslation()
    const device = useProjectStore((s) =>
        s.project?.devices.find((d) => d.id === deviceId)
    )
    const editedValue = useProjectStore(
        (s) => s.editedValues[deviceId]?.[parameter.key]
    )

    if (!device || device.status !== 'identified') return null

    const readValue = device.values[parameter.key]

    return (
        <div className="grid grid-cols-[1fr_180px] items-center gap-4 px-4 py-1.5 border-b border-border/40 last:border-b-0 hover:bg-accent/20">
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

            <ParameterCell
                deviceId={deviceId}
                parameter={parameter}
                readValue={readValue}
                editedValue={editedValue}
            />
        </div>
    )
}