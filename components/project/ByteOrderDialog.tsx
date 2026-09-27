'use client'

import { useEffect, useState } from 'react'
import type { ByteOrder } from '@core/models'
import { useProjectStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Label } from '@components/ui/label'
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@components/ui/dialog'

// =============================================================================
// ТИПЫ
// =============================================================================

interface ByteOrderDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    deviceId: string
}

// =============================================================================
// КОМПОНЕНТ
// =============================================================================

export function ByteOrderDialog({
                                    open,
                                    onOpenChange,
                                    deviceId,
                                }: ByteOrderDialogProps) {
    const { t } = useTranslation()
    const device = useProjectStore((s) =>
        s.project?.devices.find((d) => d.id === deviceId)
    )
    const updateDevice = useProjectStore((s) => s.updateDevice)

    const [swapBytes, setSwapBytes] = useState(false)
    const [swapWords, setSwapWords] = useState(false)

    useEffect(() => {
        if (open && device && device.byteOrder) {
            setSwapBytes(device.byteOrder.swapBytes)
            setSwapWords(device.byteOrder.swapWords)
        }
    }, [open, device])

    if (!device || device.status !== 'identified') return null

    function handleApply() {
        updateDevice(deviceId, {
            byteOrder: { swapBytes, swapWords },
        } as never)
        onOpenChange(false)
    }

    const order = formatByteOrder(swapBytes, swapWords)

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Порядок байт</DialogTitle>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    <p className="text-sm text-muted-foreground">
                        Порядок интерпретации 32-битных значений (real, int32, uint32).
                        Для 16-битных параметров применяется только перестановка байт.
                    </p>

                    <div className="space-y-3">
                        <div className="flex items-center gap-2">
                            <input
                                type="checkbox"
                                id="swap-bytes"
                                checked={swapBytes}
                                onChange={(e) => setSwapBytes(e.target.checked)}
                                className="h-4 w-4"
                            />
                            <Label htmlFor="swap-bytes" className="cursor-pointer">
                                Изменить порядок байт внутри регистра
                            </Label>
                        </div>

                        <div className="flex items-center gap-2">
                            <input
                                type="checkbox"
                                id="swap-words"
                                checked={swapWords}
                                onChange={(e) => setSwapWords(e.target.checked)}
                                className="h-4 w-4"
                            />
                            <Label htmlFor="swap-words" className="cursor-pointer">
                                Изменить порядок регистров
                            </Label>
                        </div>
                    </div>

                    <div className="text-sm p-3 bg-muted rounded-md">
                        Текущий формат:{' '}
                        <span className="font-mono font-medium">{order}</span>
                    </div>
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        {t('common.cancel')}
                    </Button>
                    <Button onClick={handleApply}>{t('common.save')}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

// =============================================================================
// УТИЛИТА
// =============================================================================

function formatByteOrder(swapBytes: boolean, swapWords: boolean): string {
    if (!swapBytes && !swapWords) return 'ABCD'
    if (swapBytes && !swapWords) return 'BADC'
    if (!swapBytes && swapWords) return 'CDAB'
    return 'DCBA'
}