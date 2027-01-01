'use client'

import { useEffect, useId, useMemo, useState } from 'react'
import type { BenchSimDevice } from '@core/models'
import { useProfileCatalog } from '@lib/hooks'
import { uuidV4 } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { FormField } from '@components/setup/FormField'

interface AddDeviceDialogProps {
    open: boolean
    /** Адреса имитаторов этого сервера. */
    takenUnits: number[]
    /** Адрес по умолчанию — первый, не занятый ни имитатором, ни таблицей. */
    usedUnits: number[]
    onClose: () => void
    onAdd: (device: BenchSimDevice) => void
}

/** Новый имитатор: модель из каталога (последняя версия профиля с Modbus) и адрес на линии. */
export function AddDeviceDialog({ open, takenUnits, usedUnits, onClose, onAdd }: AddDeviceDialogProps) {
    const { t } = useTranslation()
    const { entries, loading } = useProfileCatalog(open)
    const [key, setKey] = useState('')
    const [unit, setUnit] = useState('1')
    const id = useId()

    const models = useMemo(
        () =>
            entries
                .map((e) => ({ label: `${e.vendor} ${e.model}`, version: e.versions[0] }))
                .filter((m) => m.version?.protocols.some((p) => p === 'modbus-rtu' || p === 'modbus-tcp'))
                .sort((a, b) => a.label.localeCompare(b.label)),
        [entries]
    )

    useEffect(() => {
        if (!open) return
        let free = 1
        while (usedUnits.includes(free) && free < 247) free++
        setUnit(String(free))
        setKey('')
        // Адрес по умолчанию считается один раз при открытии
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open])

    const n = Number(unit)
    const unitError = !Number.isInteger(n) || n < 1 || n > 247 ? t('bench.device.unitRange') : takenUnits.includes(n) ? t('bench.device.unitTaken', { unit: n }) : undefined

    return (
        <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>{t('bench.device.new')}</DialogTitle>
                </DialogHeader>
                <form
                    className="space-y-4"
                    onSubmit={(e) => {
                        e.preventDefault()
                        if (!key || unitError) return
                        onAdd({ id: uuidV4(), unit: n, profile: key, running: false, fault: false })
                        onClose()
                    }}
                >
                    <FormField label={t('bench.device.model')} hint={!loading && models.length === 0 ? t('bench.device.noProfiles') : undefined}>
                        <Select value={key} onValueChange={setKey} disabled={models.length === 0}>
                            <SelectTrigger aria-label={t('bench.device.model')}>
                                <SelectValue placeholder={t(loading ? 'common.loading' : 'bench.device.modelPlaceholder')} />
                            </SelectTrigger>
                            <SelectContent>
                                {models.map((m) => (
                                    <SelectItem key={m.version.key} value={m.version.key}>
                                        {m.label} · v{m.version.version}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </FormField>
                    <FormField label={t('bench.device.unit')} htmlFor={`${id}-unit`} error={unitError}>
                        <Input id={`${id}-unit`} inputMode="numeric" className="w-24" value={unit} onChange={(e) => setUnit(e.target.value)} />
                    </FormField>
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={onClose}>
                            {t('common.cancel')}
                        </Button>
                        <Button type="submit" disabled={!key || unitError !== undefined}>
                            {t('bench.device.create')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
