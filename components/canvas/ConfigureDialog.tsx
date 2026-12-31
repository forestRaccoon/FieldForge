'use client'

import { useDevice, useDeviceProfile } from '@lib/stores'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@components/ui/dialog'
import { ParameterView } from '@components/device/ParameterView'

interface ConfigureDialogProps {
    deviceId: string | null
    /** Сразу с фильтром «Только изменённые». */
    editedOnly: boolean
    onClose: () => void
}

/** Параметры устройства почти на весь экран поверх схемы: офлайн-настройка и запись в устройство. */
export function ConfigureDialog({ deviceId, editedOnly, onClose }: ConfigureDialogProps) {
    const device = useDevice(deviceId)
    const profile = useDeviceProfile(deviceId)

    return (
        <Dialog open={deviceId !== null && device !== null} onOpenChange={(v) => !v && onClose()}>
            <DialogContent className="flex h-[92vh] max-w-[min(1360px,97vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(1360px,97vw)]">
                {/* Имя и модель видны в шапке таблицы — здесь только для чтения с экрана */}
                <DialogTitle className="sr-only">{device?.name ?? ''}</DialogTitle>
                <DialogDescription className="sr-only">{profile ? `${profile.vendor} ${profile.model}` : ''}</DialogDescription>
                <div className="min-h-0 flex-1">
                    {deviceId && <ParameterView key={`${deviceId}:${editedOnly}`} deviceId={deviceId} editedOnly={editedOnly} />}
                </div>
            </DialogContent>
        </Dialog>
    )
}
