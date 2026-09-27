'use client'

import { useEffect, useState } from 'react'
import type { ProfileParameter } from '@core/models'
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
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@components/ui/select'

// =============================================================================
// ТИПЫ
// =============================================================================

interface DigitsEditorProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    deviceId: string
    parameter: ProfileParameter & { valueType: 'digits' }
    currentValue: number
}

// =============================================================================
// УТИЛИТЫ РАБОТЫ С РАЗРЯДАМИ
// =============================================================================

function getDigit(value: number, position: number): number {
    return Math.floor(value / Math.pow(10, position)) % 10
}

function setDigit(value: number, position: number, digit: number): number {
    const current = getDigit(value, position)
    return value - current * Math.pow(10, position) + digit * Math.pow(10, position)
}

// =============================================================================
// КОМПОНЕНТ
// =============================================================================

export function DigitsEditor({
                                 open,
                                 onOpenChange,
                                 deviceId,
                                 parameter,
                                 currentValue,
                             }: DigitsEditorProps) {
    const { t } = useTranslation()
    const setEditedValue = useProjectStore((s) => s.setEditedValue)

    // Локальное состояние: значение, которое редактируется
    const [value, setValue] = useState(currentValue)

    useEffect(() => {
        if (open) {
            setValue(currentValue)
        }
    }, [open, currentValue])

    // ===========================================================================
    // ИЗМЕНЕНИЕ РАЗРЯДА
    // ===========================================================================

    function handleDigitChange(position: number, digit: number) {
        setValue((v) => setDigit(v, position, digit))
    }

    // ===========================================================================
    // ПРИМЕНЕНИЕ
    // ===========================================================================

    function handleApply() {
        setEditedValue(deviceId, parameter.key, value)
        onOpenChange(false)
    }

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    // Сортируем разряды по убыванию позиции — старшие сверху
    const sortedDigits = [...parameter.digits].sort(
        (a, b) => b.position - a.position
    )

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-auto">
                <DialogHeader>
                    <DialogTitle>{parameter.name.ru}</DialogTitle>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    <div className="text-xs text-muted-foreground">
                        Каждый разряд настраивается отдельно. Итоговое значение:{' '}
                        <span className="font-mono font-medium text-foreground">{value}</span>
                    </div>

                    <div className="space-y-3">
                        {sortedDigits.map((digit) => {
                            const current = getDigit(value, digit.position)
                            return (
                                <div key={digit.position} className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <Label className="text-sm">
                                            {digit.name.ru}
                                        </Label>
                                        <span className="text-xs text-muted-foreground">
                      разряд {digit.position} (×10<sup>{digit.position}</sup>)
                    </span>
                                    </div>

                                    <Select
                                        value={String(current)}
                                        onValueChange={(v) =>
                                            handleDigitChange(digit.position, Number(v))
                                        }
                                    >
                                        <SelectTrigger>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {Object.entries(digit.values).map(([code, label]) => (
                                                <SelectItem key={code} value={code}>
                                                    {code} — {label.ru}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            )
                        })}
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