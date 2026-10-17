'use client'

import { useEffect, useState } from 'react'
import { Binary, BookOpen, Cable, Copy, Loader2, PackageSearch, ScanSearch, StickyNote, Trash2, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import {
    PROTOCOL_COLORS,
    PROTOCOL_INFO,
    describeLink,
    getDeviceByteOrder,
    getProtocolFamily,
    versionInRange,
    isByteOrderOverridden,
    type DeviceAddress,
    type ProjectDevice,
} from '@core/models'
import type { DevicePatch } from '@core/runtime/types'
import { catalogApi, runtimeApi, type Manual } from '@lib/api'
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
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Checkbox } from '@components/ui/checkbox'
import { AddressEditor } from '@components/setup/AddressEditor'
import { AssignProfileDialog } from './AssignProfileDialog'
import { ByteOrderDialog, formatByteOrder } from './ByteOrderDialog'
import { CopyValuesDialog } from './CopyValuesDialog'
import { CATEGORY_ICONS, UnknownIcon } from '@components/canvas/icons'
import { DeviceStatusLamp, describeIndicator, getIndicator, type IndicatorKind } from './DeviceStatusLamp'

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

    // Руководства PDF к версии профиля устройства (если загружены в каталог)
    const [manuals, setManuals] = useState<Manual[]>([])
    useEffect(() => {
        if (!profile) return setManuals([])
        let alive = true
        catalogApi
            .manuals(profile.code)
            .then((r) => alive && setManuals(r.manuals.filter((m) => versionInRange(profile.version, m.fromVersion, m.toVersion))))
            .catch(() => alive && setManuals([]))
        return () => {
            alive = false
        }
    }, [profile])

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

    const Icon = profile ? CATEGORY_ICONS[profile.category] : UnknownIcon
    const protocolKind = env?.kind ?? null

    return (
        <div className="flex min-h-full flex-col">
            {/* --- шапка: обозначение, имя (правится на месте), модель, состояние --- */}
            <div className="border-b bg-card/40 px-4 pb-4 pt-4">
                <div className="flex items-start gap-3 pr-8">
                    <div className="flex h-12 w-10 shrink-0 items-center justify-center rounded-md border bg-background/60">
                        <Icon className="h-9 w-7 text-foreground/80" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <input
                            id="device-name"
                            aria-label={t('device.name')}
                            title={t('device.name')}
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
                            className="-mx-1 w-full truncate rounded border border-transparent bg-transparent px-1 py-0.5 text-base font-semibold outline-none hover:border-border focus:border-ring"
                        />
                        <div className="truncate text-xs text-muted-foreground">
                            {profile ? `${profile.vendor} ${profile.model} · v${profile.version}` : device.profileRef ?? t('canvas.unknown')}
                        </div>
                    </div>
                </div>

                <div className={cn('mt-3 flex items-start gap-2 rounded-md border px-3 py-2', STATE_TONE[kind])}>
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
            </div>

            <div className="flex-1 space-y-3 p-3">
                {/* --- подключение --- */}
                <Section icon={Cable} title={t('device.address')}>
                    {env && protocolKind ? (
                        <>
                            <div className="mb-3 flex items-center gap-2 text-xs">
                                <span
                                    className="rounded-full px-2 py-0.5 font-semibold text-white"
                                    style={{ background: PROTOCOL_COLORS[protocolKind] }}
                                >
                                    {PROTOCOL_INFO[protocolKind].label}
                                </span>
                                <span className="truncate font-mono text-muted-foreground">{describeLink(env.link)}</span>
                            </div>
                            <AddressEditor device={device} env={env} devices={lineDevices} onSave={saveAddress} />
                        </>
                    ) : (
                        <p className="text-xs text-muted-foreground">{t('canvas.props.detached')}</p>
                    )}
                </Section>

                {/* --- профиль --- */}
                <Section icon={PackageSearch} title={t('device.profile')}>
                    <div className="text-sm">
                        {profile ? (
                            <div className="font-medium">
                                {profile.vendor} {profile.model}
                                <span className="ml-1.5 font-mono text-xs font-normal text-muted-foreground">v{profile.version}</span>
                            </div>
                        ) : device.profileRef ? (
                            <div className="font-mono text-xs text-status-warning">{device.profileRef}</div>
                        ) : (
                            <div className="italic text-muted-foreground">{t('device.profileNotAssigned')}</div>
                        )}
                        <div className="mt-0.5 text-xs text-muted-foreground">
                            {t('props.discovered', { method: t(`device.discovery.${device.discovery.method}`) })}
                        </div>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void handleIdentify()}
                            disabled={!connected || identifying}
                            title={connected ? undefined : t('device.identifyNeedsConnection')}
                        >
                            {identifying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanSearch className="h-3.5 w-3.5" />}
                            {identifying ? t('device.identifying') : t('device.identify')}
                        </Button>
                        <Button variant="outline" size="sm" onClick={openAssign}>
                            <PackageSearch className="h-3.5 w-3.5" />
                            {device.profileRef ? t('device.changeProfile') : t('device.assignProfile')}
                        </Button>
                    </div>

                    {isModbus && profile && (
                        <button
                            type="button"
                            onClick={() => setByteOrderOpen(true)}
                            title={t('props.byteOrderChange')}
                            className="mt-3 flex w-full items-center gap-2 rounded-md border bg-background/40 px-3 py-2 text-left text-sm transition-colors hover:bg-accent"
                        >
                            <Binary className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <span className="flex-1 text-xs text-muted-foreground">{t('device.byteOrder')}</span>
                            <span className="font-mono text-xs font-semibold">{formatByteOrder(getDeviceByteOrder(device, profile))}</span>
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                {isByteOrderOverridden(device) ? t('device.byteOrder.custom') : t('device.byteOrder.fromProfile')}
                            </span>
                        </button>
                    )}

                    {manuals.map((m) => (
                        <a
                            key={m.id}
                            href={catalogApi.manualUrl(profile!.code, m.id)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-2 flex items-center gap-2 rounded-md border bg-background/40 px-3 py-2 text-sm transition-colors hover:bg-accent"
                        >
                            <BookOpen className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate">{m.title || m.fileName}</span>
                            <span className="shrink-0 text-xs text-muted-foreground">{t('manual.forDevice')}</span>
                        </a>
                    ))}

                    {device.profileRef && (
                        <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={() => setCopyOpen(true)}>
                            <Copy className="h-3.5 w-3.5" />
                            {t('copy.button')}
                        </Button>
                    )}
                </Section>

                {/* --- опрос --- */}
                <label className="flex cursor-pointer items-start gap-3 rounded-lg border bg-card/40 p-3 transition-colors hover:bg-card/70">
                    <Checkbox
                        className="mt-0.5"
                        checked={device.enabled}
                        onChange={(e) => void patch({ enabled: e.target.checked })}
                    />
                    <span>
                        <span className="block text-sm font-medium">{t('device.enabled')}</span>
                        <span className="block text-xs text-muted-foreground">{t('device.enabledHint')}</span>
                    </span>
                </label>

                {/* --- заметки --- */}
                <Section icon={StickyNote} title={t('device.notes')}>
                    <textarea
                        id="device-notes"
                        aria-label={t('device.notes')}
                        value={notes}
                        maxLength={10_000}
                        placeholder={t('device.notesPlaceholder')}
                        onChange={(e) => setNotes(e.target.value)}
                        onBlur={commitNotes}
                        rows={3}
                        className="w-full resize-y rounded-md border bg-background/40 px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-ring"
                    />
                </Section>
            </div>

            <div className="border-t p-3">
                <Button
                    variant="outline"
                    size="sm"
                    className="w-full border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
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

/** Фон плашки состояния: зелёный — на связи, красный — пропала, жёлтый — проблема профиля. */
const STATE_TONE: Record<IndicatorKind, string> = {
    running: 'border-status-online/30 bg-status-online/10',
    online: 'border-status-online/30 bg-status-online/10',
    offline: 'border-status-error/30 bg-status-error/10',
    profileIssue: 'border-status-warning/30 bg-status-warning/10',
    noProfile: 'border-border bg-muted/40',
    unknown: 'border-border bg-muted/40',
    disconnected: 'border-border bg-muted/40',
    detached: 'border-dashed border-border bg-muted/30',
    disabled: 'border-dashed border-border bg-muted/30',
}

function Section({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: React.ReactNode }) {
    return (
        <section className="rounded-lg border bg-card/40 p-3">
            <h4 className="mb-2.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <Icon className="h-3.5 w-3.5" />
                {title}
            </h4>
            {children}
        </section>
    )
}