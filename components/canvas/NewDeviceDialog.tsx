'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { PROTOCOLS, PROTOCOL_COLORS, PROTOCOL_INFO, type Point, type Protocol } from '@core/models'
import { runtimeApi } from '@lib/api'
import { useProjectStore } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { FormField } from '@components/setup/FormField'
import { UnknownIcon } from './icons'

interface NewDeviceDialogProps {
    /** Место на схеме, куда добавить; null — диалог закрыт. */
    position: Point | null
    onClose: () => void
}

/** Пустое устройство (Unknown): протоколы задаются сразу — по ним потом работает опознание. */
export function NewDeviceDialog({ position, onClose }: NewDeviceDialogProps) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const [name, setName] = useState('Unknown')
    const [protocols, setProtocols] = useState<Protocol[]>(['modbus-rtu'])
    const [submitted, setSubmitted] = useState(false)
    const [busy, setBusy] = useState(false)

    useEffect(() => {
        if (!position) return
        setName('Unknown')
        setProtocols(['modbus-rtu'])
        setSubmitted(false)
    }, [position])

    const nameError = submitted && !name.trim() ? t('setup.error.required') : undefined
    const protocolsError = submitted && protocols.length === 0 ? t('canvas.newDevice.protocolsRequired') : undefined

    function toggle(p: Protocol) {
        // Порядок портов на узле — как в списке протоколов
        setProtocols((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : PROTOCOLS.filter((x) => x === p || cur.includes(x))))
    }

    async function create() {
        setSubmitted(true)
        if (!position || !name.trim() || protocols.length === 0) return
        setBusy(true)
        try {
            const { deviceIds } = await runtimeApi.addDevices([
                { name: name.trim(), profileRef: null, protocols, position, method: 'manual' },
            ])
            if (deviceIds[0]) useProjectStore.getState().selectDevice(deviceIds[0])
            onClose()
        } catch (e) {
            showError(e)
        } finally {
            setBusy(false)
        }
    }

    return (
        <Dialog open={position !== null} onOpenChange={(v) => !v && !busy && onClose()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <UnknownIcon className="h-6 w-5 text-muted-foreground" />
                        {t('canvas.newDevice.title')}
                    </DialogTitle>
                    <DialogDescription>{t('canvas.newDevice.text')}</DialogDescription>
                </DialogHeader>

                <form
                    id="new-device-form"
                    className="space-y-4"
                    onSubmit={(e) => {
                        e.preventDefault()
                        void create()
                    }}
                >
                    <FormField label={t('device.name')} htmlFor="new-device-name" error={nameError}>
                        <Input
                            id="new-device-name"
                            autoFocus
                            value={name}
                            maxLength={100}
                            onChange={(e) => setName(e.target.value)}
                        />
                    </FormField>
                    <FormField label={t('canvas.newDevice.protocols')} error={protocolsError}>
                        <div className="grid grid-cols-2 gap-1.5">
                            {PROTOCOLS.map((p) => (
                                <label
                                    key={p}
                                    className={cn(
                                        'flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm transition-colors',
                                        protocols.includes(p) ? 'border-primary/60 bg-primary/5' : 'hover:bg-accent/50'
                                    )}
                                >
                                    <input
                                        type="checkbox"
                                        className="h-4 w-4"
                                        checked={protocols.includes(p)}
                                        onChange={() => toggle(p)}
                                    />
                                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: PROTOCOL_COLORS[p] }} />
                                    {PROTOCOL_INFO[p].label}
                                </label>
                            ))}
                        </div>
                    </FormField>
                </form>

                <DialogFooter>
                    <Button variant="outline" onClick={onClose} disabled={busy}>
                        {t('common.cancel')}
                    </Button>
                    <Button type="submit" form="new-device-form" disabled={busy}>
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        {t('canvas.add')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
