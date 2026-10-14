'use client'

import { useDevice } from '@lib/stores'
import { useTranslation } from '@/messages'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@components/ui/dialog'
import { ParameterView } from '@components/device/ParameterView'

/** Конфигурирование устройства: таблица параметров поверх схемы. */
export function ConfigureDialog({ deviceId, onClose }: { deviceId: string | null; onClose: () => void }) {
    const { t } = useTranslation()
    const device = useDevice(deviceId)

    return (
        <Dialog open={deviceId !== null && device !== null} onOpenChange={(v) => !v && onClose()}>
            <DialogContent className="flex h-[88vh] max-w-[min(1280px,96vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(1280px,96vw)]">
                <div className="flex h-11 shrink-0 items-center gap-2 border-b px-4 pr-12">
                    <DialogTitle className="text-sm font-medium">{t('canvas.menu.configure')}</DialogTitle>
                    <DialogDescription className="truncate text-sm text-muted-foreground">· {device?.name ?? ''}</DialogDescription>
                </div>
                <div className="min-h-0 flex-1">{deviceId && <ParameterView key={deviceId} deviceId={deviceId} />}</div>
            </DialogContent>
        </Dialog>
    )
}
