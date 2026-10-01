'use client'

import { useEffect, useRef, useState } from 'react'
import type { DigitsParameter } from '@core/models'
import { getDigit, getDigitsWidth, localize, setDigit, validateValue } from '@core/values'
import { describeValueIssue } from '@lib/i18n/errors'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Label } from '@components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'

interface DigitsDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    parameter: DigitsParameter
    value: number | undefined
    onApply: (value: number) => void
}

export function DigitsDialog({ open, onOpenChange, parameter, value, onApply }: DigitsDialogProps) {
    const { t, locale } = useTranslation()
    const [current, setCurrent] = useState(0)

    // Начальное значение — в момент открытия; обновления опроса его не сбрасывают
    const wasOpen = useRef(false)
    useEffect(() => {
        if (open && !wasOpen.current) setCurrent(value ?? parameter.default ?? 0)
        wasOpen.current = open
    }, [open, value, parameter.default])

    const digits = [...parameter.digits].sort((a, b) => b.position - a.position)
    const issue = validateValue(parameter, current)
    const width = getDigitsWidth(parameter)

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{localize(parameter.name, locale)}</DialogTitle>
                    <DialogDescription>{t('digits.description')}</DialogDescription>
                </DialogHeader>

                <div className="-mx-6 flex-1 space-y-4 overflow-y-auto px-6">
                    {digits.map((d) => {
                        const digit = getDigit(current, d.position)
                        const described = Object.prototype.hasOwnProperty.call(d.values, String(digit))
                        const options = Object.entries(d.values).sort((a, b) => Number(a[0]) - Number(b[0]))
                        return (
                            <div key={d.position} className="space-y-1.5">
                                <div className="flex items-baseline justify-between gap-2">
                                    <Label>{localize(d.name, locale)}</Label>
                                    <span className="text-xs text-muted-foreground">
                                        {t('digits.position', { position: d.position })}
                                    </span>
                                </div>
                                <Select
                                    value={String(digit)}
                                    onValueChange={(v) => setCurrent((c) => setDigit(c, d.position, Number(v)))}
                                >
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {!described && (
                                            <SelectItem value={String(digit)}>{t('digits.unknown', { digit })}</SelectItem>
                                        )}
                                        {options.map(([code, label]) => (
                                            <SelectItem key={code} value={code}>
                                                {code} — {localize(label, locale)}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        )
                    })}
                </div>

                <div className="flex items-center justify-between rounded-md bg-muted px-3 py-2 text-sm">
                    <span className="text-muted-foreground">{t('digits.result')}</span>
                    <span className="font-mono font-medium">{String(current).padStart(width, '0')}</span>
                </div>
                {issue && <p className="text-xs text-destructive">{describeValueIssue(issue, t)}</p>}

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        {t('common.cancel')}
                    </Button>
                    <Button
                        disabled={issue !== null}
                        onClick={() => {
                            onApply(current)
                            onOpenChange(false)
                        }}
                    >
                        {t('common.apply')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}