'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Loader2, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { getDeviceByteOrder, getProfileByteOrder, isByteOrderOverridden, type ByteOrder } from '@core/models'
import { runtimeApi } from '@lib/api'
import { useDevice, useDeviceProfile, useProjectStore } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'

const OPTIONS = [
    { id: 'ABCD', order: { swapBytes: false, swapWords: false }, registers: ['0x1234', '0x5678'] },
    { id: 'BADC', order: { swapBytes: true, swapWords: false }, registers: ['0x3412', '0x7856'] },
    { id: 'CDAB', order: { swapBytes: false, swapWords: true }, registers: ['0x5678', '0x1234'] },
    { id: 'DCBA', order: { swapBytes: true, swapWords: true }, registers: ['0x7856', '0x3412'] },
] as const

export type ByteOrderId = (typeof OPTIONS)[number]['id']

export function formatByteOrder(order: ByteOrder): ByteOrderId {
    return OPTIONS.find((o) => o.order.swapBytes === order.swapBytes && o.order.swapWords === order.swapWords)!.id
}

interface ByteOrderDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    deviceId: string
}

export function ByteOrderDialog({ open, onOpenChange, deviceId }: ByteOrderDialogProps) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const device = useDevice(deviceId)
    const profile = useDeviceProfile(deviceId)
    const [selected, setSelected] = useState<ByteOrderId>('ABCD')
    const [busy, setBusy] = useState(false)

    const current = device ? formatByteOrder(getDeviceByteOrder(device, profile)) : 'ABCD'
    const fromProfile = profile ? formatByteOrder(getProfileByteOrder(profile)) : 'ABCD'
    const overridden = device ? isByteOrderOverridden(device) : false

    // Выбор — в момент открытия; обновления проекта его не сбрасывают
    const wasOpen = useRef(false)
    useEffect(() => {
        if (open && !wasOpen.current) setSelected(current)
        wasOpen.current = open
    }, [open, current])

    async function send(order: ByteOrder | null) {
        setBusy(true)
        try {
            const { project } = await runtimeApi.setByteOrder(deviceId, order)
            useProjectStore.getState().applyProject(project)
            toast.success(t('byteOrder.saved'))
            onOpenChange(false)
        } catch (e) {
            showError(e)
        } finally {
            setBusy(false)
        }
    }

    function save() {
        if (selected === current) {
            onOpenChange(false)
            return
        }
        // Совпало с профилем — переопределение снимается
        const order = OPTIONS.find((o) => o.id === selected)!.order
        void send(selected === fromProfile ? null : { ...order })
    }

    return (
        <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{t('byteOrder.title')}</DialogTitle>
                    <DialogDescription>{t('byteOrder.text')}</DialogDescription>
                </DialogHeader>

                <div className="space-y-2">
                    {OPTIONS.map((o) => {
                        const active = o.id === selected
                        return (
                            <button
                                key={o.id}
                                type="button"
                                onClick={() => setSelected(o.id)}
                                className={cn(
                                    'flex w-full items-start gap-3 rounded-md border px-3 py-2 text-left transition-colors',
                                    active ? 'border-primary bg-primary/10' : 'hover:bg-accent/50'
                                )}
                            >
                                <span
                                    className={cn(
                                        'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                                        active ? 'border-primary bg-primary' : 'border-muted-foreground'
                                    )}
                                >
                                    {active && <Check className="h-3 w-3 text-primary-foreground" />}
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="flex items-center gap-2">
                                        <span className="font-mono text-sm font-medium">{o.id}</span>
                                        {o.id === fromProfile && (
                                            <span className="rounded bg-muted px-1.5 text-[10px] text-muted-foreground">
                                                {t('byteOrder.profile')}
                                            </span>
                                        )}
                                    </span>
                                    <span className="block text-xs text-muted-foreground">{t(`byteOrder.option.${o.id}`)}</span>
                                    <span className="mt-1 block font-mono text-[11px] text-muted-foreground">
                                        R0 = {o.registers[0]} · R1 = {o.registers[1]}
                                    </span>
                                </span>
                            </button>
                        )
                    })}
                </div>

                <p className="text-xs text-muted-foreground">{t('byteOrder.resetNote')}</p>

                <DialogFooter className="gap-2 sm:gap-0">
                    {overridden && (
                        <Button variant="ghost" className="sm:mr-auto" onClick={() => void send(null)} disabled={busy}>
                            <RotateCcw className="h-4 w-4" />
                            {t('byteOrder.reset')}
                        </Button>
                    )}
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                        {t('common.cancel')}
                    </Button>
                    <Button onClick={save} disabled={busy}>
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        {t('common.apply')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}