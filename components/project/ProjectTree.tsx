'use client'

import { Circle, Activity } from 'lucide-react'
import type { ProjectDevice } from '@core/models'
import { formatDeviceAddress } from '@core/models'
import { useProjectStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { cn } from '@lib/utils'

// =============================================================================
// ИНДИКАТОР СТАТУСА
// =============================================================================

function StatusDot({
                       connection,
                       run,
                   }: {
    connection: 'unknown' | 'online' | 'offline'
    run: 'unknown' | 'running' | 'stopped'
}) {
    if (connection === 'offline') {
        return <Circle className="h-3 w-3 fill-status-error text-status-error" />
    }

    if (connection === 'online') {
        if (run === 'running') {
            return <Activity className="h-3 w-3 text-status-online" />
        }
        return <Circle className="h-3 w-3 fill-status-online text-status-online" />
    }

    return <Circle className="h-3 w-3 text-status-unknown" />
}

// =============================================================================
// ЭЛЕМЕНТ ДЕРЕВА
// =============================================================================

function DeviceItem({ device }: { device: ProjectDevice }) {
    const selectedId = useProjectStore((s) => s.selectedDeviceId)
    const selectDevice = useProjectStore((s) => s.selectDevice)

    // Селектор возвращает либо ссылку на объект из стора, либо undefined.
    // Ссылка стабильна, пока стор не обновится — ререндеры не зацикливаются.
    const runtime = useProjectStore((s) => s.deviceRuntime[device.id])

    const isSelected = selectedId === device.id
    const isUnknown = device.status === 'unknown'
    const disabled = !device.enabled

    return (
        <button
            type="button"
            onClick={() => selectDevice(device.id)}
            className={cn(
                'w-full flex items-center gap-2 px-3 py-1.5 text-left text-sm rounded-md transition-colors',
                isSelected ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/50',
                disabled && 'opacity-50'
            )}
        >
            <StatusDot
                connection={runtime?.connectionState ?? 'unknown'}
                run={runtime?.runState ?? 'unknown'}
            />
            <span
                className={cn(
                    'flex-1 truncate',
                    isUnknown && 'italic text-muted-foreground'
                )}
            >
        {device.name}
      </span>
            <span className="text-xs text-muted-foreground font-mono shrink-0">
        ({formatDeviceAddress(device)})
      </span>
        </button>
    )
}

// =============================================================================
// ДЕРЕВО
// =============================================================================

export function ProjectTree() {
    const { t } = useTranslation()
    const project = useProjectStore((s) => s.project)

    if (!project) return null

    const enabledDevices = project.devices.filter((d) => d.enabled)
    const disabledDevices = project.devices.filter((d) => !d.enabled)

    return (
        <div className="space-y-0.5">
            {enabledDevices.map((d) => (
                <DeviceItem key={d.id} device={d} />
            ))}

            {disabledDevices.length > 0 && (
                <>
                    <div className="px-3 pt-3 pb-1 text-xs text-muted-foreground uppercase">
                        {t('project.disabledDevices')}
                    </div>
                    {disabledDevices.map((d) => (
                        <DeviceItem key={d.id} device={d} />
                    ))}
                </>
            )}

            {project.devices.length === 0 && (
                <div className="px-3 py-4 text-xs text-muted-foreground text-center">
                    {t('project.devicesEmpty')}
                </div>
            )}
        </div>
    )
}