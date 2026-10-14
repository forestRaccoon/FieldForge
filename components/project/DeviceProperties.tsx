'use client'

import { useEffect, useState } from 'react'
import { Binary, Copy, Loader2, PackageSearch, ScanSearch, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
    getDeviceByteOrder,
    getProtocolFamily,
    isByteOrderOverridden,
    type DeviceAddress,
    type ProjectDevice,
} from '@core/models'
import type { DevicePatch } from '@core/runtime/types'
import { runtimeApi } from '@lib/api'
import {
    confirmAction,
    getLines,
    useDevice,
    useDeviceConnected,
    useDeviceEnvironment,
    useDeviceProfile,
    useProjectStore,
} from '@lib/stores'
import { useDeviceActions, useErrorToast, useNow } from '@lib/hooks'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Checkbox } from '@components/ui/checkbox'
import { Input } from '@components/ui/input'
import { Label } from '@components/ui/label'
import { AddressEditor } from '@components/setup/AddressEditor'
import { AssignProfileDialog } from './AssignProfileDialog'
import { ByteOrderDialog, formatByteOrder } from './ByteOrderDialog'
import { CopyValuesDialog } from './CopyValuesDialog'
import { DeviceStatusLamp, describeIndicator, getIndicator } from './DeviceStatusLamp'

const NO_DEVICES: ProjectDevice[] = []

export function DeviceProperties({ deviceId }: { deviceId: string }) {
    const { t, tp, locale } = useTranslation()
    const showError = useErrorToast()
    const device = useDevice(deviceId)
    const profile = useDeviceProfile(deviceId)
    const env = useDeviceEnvironment(deviceId)
    const project = useProjectStore((s) => s.project)
    const live = useProjectStore((s) => s.devices[deviceId])
    const connected = useDeviceConnected(deviceId)
    const { identify, identifying } = useDeviceActions(deviceId)
    const now = useNow(5000)

    const [name, setName] = useState(device?.name ?? '')
    const [notes, setNotes] = useState(device?.notes ?? '')
    const [assignOpen, setAssignOpen] = useState(false)
    const [candidates, setCandidates] = useState<string[] | undefined>(undefined)
    const [byteOrderOpen, setByteOrderOpen] = useState(false)
    const [copyOpen, setCopyOpen] = useState(false)

    useEffect(() => setName(device?.name ?? ''), [device?.name])
    useEffect(() => setNotes(device?.notes ?? ''), [device?.notes])

    // Адреса уникальны в пределах линии устройства
    const lineDevices =
        project && env ? project.devices.filter((d) => getLines(project).get(d.id) === env.id) : NO_DEVICES

    if (!device) return null

    async function patch(p: DevicePatch): Promise<boolean> {
        try {
            const { project } = await runtimeApi.patchDevice(deviceId, p)
            useProjectStore.getState().applyProject(project)
            return true
        } catch (e) {
            showError(e)
            return false
        }
    }

    function commitName() {
        const trimmed = name.trim()
        if (!trimmed) setName(device!.name)
        else if (trimmed !== device!.name) void patch({ name: trimmed })
    }

    function commitNotes() {
        if (notes !== device!.notes) void patch({ notes })
    }

    async function saveAddress(address: DeviceAddress): Promise<boolean> {
        const ok = await patch({ address })
        if (ok) toast.success(t('props.addressSaved'))
        return ok
    }

    async function handleIdentify() {
        const result = await identify()
        if (result && !result.assigned && result.identification.candidates.length > 1) {
            setCandidates(result.identification.candidates)
            setAssignOpen(true)
        }
    }

    function openAssign() {
        setCandidates(undefined)
        setAssignOpen(true)
    }

    async function remove() {
        const ok = await confirmAction({
            title: t('device.delete'),
            description: t('device.deleteConfirm', { name: device!.name }),
            confirmText: t('common.delete'),
            destructive: true,
        })
        if (!ok) return
        try {
            const { project } = await runtimeApi.removeDevice(deviceId)
            useProjectStore.getState().applyProject(project)
            toast.success(t('device.deleted'))
        } catch (e) {
            showError(e)
        }
    }

    const kind = getIndicator(device, live, connected, env !== null)
    const stateLines = describeIndicator(kind, live, t, tp, now, locale).split('\n')
    const isModbus = device.protocols.some((p) => getProtocolFamily(p) === 'modbus')

    return (
        <div className="space-y-5 p-4">
            <h3 className="text-sm font-medium">{t('device.properties')}</h3>

            {/* --- состояние --- */}
            <div className="flex items-start gap-2 rounded-md bg-muted/50 px-3 py-2">
                <DeviceStatusLamp kind={kind} className="mt-0.5" />
                <div className="min-w-0 text-xs">
                    <div className="font-medium">{stateLines[0]}</div>
                    {stateLines.slice(1).map((line) => (
                        <div key={line} className="text-muted-foreground">
                            {line}
                        </div>
                    ))}
                </div>
            </div>

            {/* --- имя --- */}
            <div className="space-y-1.5">
                <Label htmlFor="device-name">{t('device.name')}</Label>
                <Input
                    id="device-name"
                    value={name}
                    maxLength={100}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={commitName}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                        if (e.key === 'Escape') {
                            setName(device.name)
                            ;(e.target as HTMLInputElement).blur()
                        }
                    }}
                />
            </div>

            {/* --- адрес --- */}
            <div className="space-y-1.5">
                <Label>{t('device.address')}</Label>
                {env ? (
                    <AddressEditor device={device} env={env} devices={lineDevices} onSave={saveAddress} />
                ) : (
                    <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">{t('canvas.props.detached')}</p>
                )}
            </div>

            {/* --- профиль --- */}
            <div className="space-y-2">
                <Label>{t('device.profile')}</Label>
                <div className="rounded-md bg-muted/50 px-3 py-2 text-sm">
                    {profile ? (
                        <>
                            <div className="font-medium">
                                {profile.vendor} {profile.model}
                            </div>
                            <div className="font-mono text-xs text-muted-foreground">v{profile.version}</div>
                        </>
                    ) : device.profileRef ? (
                        <div className="font-mono text-xs text-status-warning">{device.profileRef}</div>
                    ) : (
                        <div className="italic text-muted-foreground">{t('device.profileNotAssigned')}</div>
                    )}
                    <div className="mt-1 text-xs text-muted-foreground">
                        {t('props.discovered', { method: t(`device.discovery.${device.discovery.method}`) })}
                    </div>
                </div>
                <div className="flex gap-2">
                    <Button
                        variant="outline"
                        size="sm"
                        className="flex-1"
                        onClick={() => void handleIdentify()}
                        disabled={!connected || identifying}
                        title={connected ? undefined : t('device.identifyNeedsConnection')}
                    >
                        {identifying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanSearch className="h-3.5 w-3.5" />}
                        {identifying ? t('device.identifying') : t('device.identify')}
                    </Button>
                    <Button variant="outline" size="sm" className="flex-1" onClick={openAssign}>
                        <PackageSearch className="h-3.5 w-3.5" />
                        {device.profileRef ? t('device.changeProfile') : t('device.assignProfile')}
                    </Button>
                </div>
            </div>

            {/* --- порядок байт (Modbus) --- */}
            {isModbus && profile && (
                <div className="space-y-1.5">
                    <Label>{t('device.byteOrder')}</Label>
                    <div className="flex items-center gap-2">
                        <div className="flex-1 rounded-md bg-muted/50 px-3 py-1.5 text-sm">
                            <span className="font-mono font-medium">{formatByteOrder(getDeviceByteOrder(device, profile))}</span>
                            <span className="ml-2 text-xs text-muted-foreground">
                                {isByteOrderOverridden(device) ? t('device.byteOrder.custom') : t('device.byteOrder.fromProfile')}
                            </span>
                        </div>
                        <Button
                            variant="outline"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => setByteOrderOpen(true)}
                            title={t('props.byteOrderChange')}
                        >
                            <Binary className="h-4 w-4" />
                        </Button>
                    </div>
                </div>
            )}

            {/* --- перенос настроек с другого устройства --- */}
            {device.profileRef && (
                <div className="space-y-1.5">
                    <Button variant="outline" size="sm" className="w-full" onClick={() => setCopyOpen(true)}>
                        <Copy className="h-3.5 w-3.5" />
                        {t('copy.button')}
                    </Button>
                </div>
            )}

            {/* --- опрос --- */}
            <label className="flex cursor-pointer items-start gap-2">
                <Checkbox
                    className="mt-0.5"
                    checked={device.enabled}
                    onChange={(e) => void patch({ enabled: e.target.checked })}
                />
                <span>
                    <span className="block text-sm">{t('device.enabled')}</span>
                    <span className="block text-xs text-muted-foreground">{t('device.enabledHint')}</span>
                </span>
            </label>

            {/* --- заметки --- */}
            <div className="space-y-1.5">
                <Label htmlFor="device-notes">{t('device.notes')}</Label>
                <textarea
                    id="device-notes"
                    value={notes}
                    maxLength={10_000}
                    placeholder={t('device.notesPlaceholder')}
                    onChange={(e) => setNotes(e.target.value)}
                    onBlur={commitNotes}
                    rows={3}
                    className="w-full resize-y rounded-md border bg-transparent px-3 py-2 text-sm shadow-sm outline-none focus:ring-1 focus:ring-ring"
                />
            </div>

            <div className="border-t pt-4">
                <Button
                    variant="ghost"
                    size="sm"
                    className="w-full text-destructive hover:text-destructive"
                    onClick={() => void remove()}
                >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t('device.delete')}
                </Button>
            </div>

            <AssignProfileDialog open={assignOpen} onOpenChange={setAssignOpen} deviceId={deviceId} candidates={candidates} />
            <ByteOrderDialog open={byteOrderOpen} onOpenChange={setByteOrderOpen} deviceId={deviceId} />
            <CopyValuesDialog open={copyOpen} onOpenChange={setCopyOpen} deviceId={deviceId} />
        </div>
    )
}