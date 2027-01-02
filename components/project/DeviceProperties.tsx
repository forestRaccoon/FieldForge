'use client'

import { useEffect, useState } from 'react'
import {
    Binary,
    BookmarkPlus,
    BookOpen,
    ChevronRight,
    ClipboardCopy,
    FileInput,
    GitCompareArrows,
    Layers,
    Loader2,
    MoreHorizontal,
    PackageSearch,
    PencilLine,
    Rocket,
    ScanSearch,
    SlidersHorizontal,
    Trash2,
    X,
    type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import {
    PROTOCOL_COLORS,
    PROTOCOL_INFO,
    PROTOCOL_INK,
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
    useSimulated,
} from '@lib/stores'
import { useDeviceActions, useErrorToast, useNow } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Checkbox } from '@components/ui/checkbox'
import { StateToggle } from '@components/ui/state-toggle'
import { Tip } from '@components/ui/tip'
import { AddressEditor } from '@components/setup/AddressEditor'
import { ContextMenu } from '@components/canvas/ContextMenu'
import { CATEGORY_ICONS, UnknownIcon } from '@components/canvas/icons'
import { formatByteOrder } from './ByteOrderDialog'
import { openConfigure, openDeviceDialog } from './DeviceDialogs'
import { DeviceStatusLamp, describeIndicator, getIndicator, useFaultText } from './DeviceStatusLamp'

const NO_DEVICES: ProjectDevice[] = []

/** Панель справа: что за устройство, главное действие — «Параметры», затем связь, профиль, настройки, заметки. */
export function DeviceProperties({ deviceId, onClose }: { deviceId: string; onClose: () => void }) {
    const { t, tp, locale } = useTranslation()
    const showError = useErrorToast()
    const device = useDevice(deviceId)
    const profile = useDeviceProfile(deviceId)
    const env = useDeviceEnvironment(deviceId)
    const project = useProjectStore((s) => s.project)
    const live = useProjectStore((s) => s.devices[deviceId])
    const unwritten = useProjectStore((s) => Object.keys(s.edits[deviceId] ?? {}).length)
    const connected = useDeviceConnected(deviceId)
    const simulated = useSimulated()
    const { identify, identifying } = useDeviceActions(deviceId)
    const now = useNow(5000)
    const faultText = useFaultText(deviceId, locale)

    const [name, setName] = useState(device?.name ?? '')
    const [notes, setNotes] = useState(device?.notes ?? '')
    const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)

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

    async function simulate(state: { running: boolean; fault: boolean }) {
        try {
            await runtimeApi.simulate(deviceId, state)
        } catch (e) {
            showError(e)
        }
    }

    async function handleIdentify() {
        const result = await identify()
        if (result && !result.assigned && result.identification.candidates.length > 1) {
            openDeviceDialog({ type: 'assign', deviceId, candidates: result.identification.candidates })
        }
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
    const stateLines = describeIndicator(kind, live, t, tp, now, locale, faultText).split('\n')
    const isModbus = device.protocols.some((p) => getProtocolFamily(p) === 'modbus')
    const Icon = profile ? CATEGORY_ICONS[profile.category] : UnknownIcon
    const offHint = connected ? undefined : t('canvas.menu.needsConnection')

    return (
        <div className="flex min-h-full flex-col">
            {/* --- шапка: обозначение, имя (правится на месте), модель, состояние --- */}
            <div className="px-4 pb-3 pt-3">
                <div className="flex items-start gap-3">
                    <Icon className="mt-0.5 h-12 w-9 shrink-0 text-foreground/75" />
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
                    <div className="-mr-2 -mt-1 flex shrink-0">
                        <PanelIcon
                            label={t('project.more')}
                            expanded={menu !== null}
                            onClick={(e) => {
                                const r = e.currentTarget.getBoundingClientRect()
                                setMenu({ x: r.left - 160, y: r.bottom + 4 })
                            }}
                        >
                            <MoreHorizontal className="h-4 w-4" />
                        </PanelIcon>
                        <PanelIcon label={t('common.close')} onClick={onClose}>
                            <X className="h-4 w-4" />
                        </PanelIcon>
                    </div>
                </div>

                <div className="mt-2.5 flex items-start gap-2 text-xs">
                    <DeviceStatusLamp kind={kind} />
                    <div className="min-w-0">
                        <div className="font-medium">{stateLines[0]}</div>
                        {stateLines.slice(1).map((line) => (
                            <div key={line} className="text-muted-foreground">
                                {line}
                            </div>
                        ))}
                    </div>
                </div>

                {/* --- имитация: состояние устройства задаёт пользователь (команда пуска имитатором не исполняется) --- */}
                {simulated && connected && live?.link === 'online' && profile?.status && (
                    <div className="mt-2.5 flex gap-1.5">
                        <StateToggle
                            tone="online"
                            pressed={live.run === 'running'}
                            onClick={() => void simulate({ running: live.run !== 'running', fault: false })}
                        >
                            {t('bench.device.running')}
                        </StateToggle>
                        {profile.status.fault && (
                            <StateToggle tone="error" pressed={live.fault} onClick={() => void simulate({ running: false, fault: !live.fault })}>
                                {t('bench.device.fault')}
                            </StateToggle>
                        )}
                    </div>
                )}

                {/* --- главное действие: параметры (офлайн-настройка, запись в устройство) --- */}
                <div className="mt-3 space-y-2">
                    {profile ? (
                        <Button className="w-full justify-start" onClick={() => openConfigure(deviceId)}>
                            <SlidersHorizontal className="h-4 w-4" />
                            {t('canvas.menu.configure')}
                            <kbd className="ml-auto font-mono text-2xs opacity-70">Enter</kbd>
                        </Button>
                    ) : (
                        <Button className="w-full justify-start" onClick={() => openDeviceDialog({ type: 'assign', deviceId })}>
                            <PackageSearch className="h-4 w-4" />
                            {t('device.assignProfile')}
                        </Button>
                    )}
                    {(profile?.commissioning || unwritten > 0) && (
                        <div className="flex gap-2">
                            {profile?.commissioning && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="flex-1"
                                    onClick={() => openDeviceDialog({ type: 'commissioning', deviceId })}
                                >
                                    <Rocket className="h-3.5 w-3.5" />
                                    {t('commissioning.button')}
                                </Button>
                            )}
                            {unwritten > 0 && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="flex-1 border-status-warning/50 text-status-warning hover:bg-status-warning/10 hover:text-status-warning"
                                    title={t('props.unwrittenHint')}
                                    onClick={() => openConfigure(deviceId, { edited: true })}
                                >
                                    <PencilLine className="h-3.5 w-3.5" />
                                    {t('project.unwrittenShort', { count: unwritten })}
                                </Button>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* --- связь --- */}
            <Section title={t('props.section.link')}>
                {env ? (
                    <>
                        <div className="mb-2.5 flex items-center gap-2 text-xs">
                            <span
                                className="rounded-[4px] px-1.5 py-0.5 font-semibold"
                                style={{ background: PROTOCOL_COLORS[env.kind], color: PROTOCOL_INK[env.kind] }}
                            >
                                {PROTOCOL_INFO[env.kind].label}
                            </span>
                            <span className="truncate font-mono text-muted-foreground">{describeLink(env.link)}</span>
                        </div>
                        <AddressEditor device={device} env={env} devices={lineDevices} onSave={saveAddress} />
                    </>
                ) : (
                    <p className="text-xs text-muted-foreground">{t('canvas.props.detached')}</p>
                )}
                <label className="mt-3 flex cursor-pointer items-start gap-2.5">
                    <Checkbox className="mt-0.5" checked={device.enabled} onChange={(e) => void patch({ enabled: e.target.checked })} />
                    <span>
                        <span className="block text-sm">{t('device.enabled')}</span>
                        <span className="block text-xs text-muted-foreground">{t('device.enabledHint')}</span>
                    </span>
                </label>
            </Section>

            {/* --- профиль --- */}
            <Section title={t('device.profile')}>
                <div className="text-sm">
                    {profile ? (
                        <div className="font-medium">
                            {profile.vendor} {profile.model}
                            <span className="ml-1.5 font-mono text-xs font-normal text-muted-foreground">v{profile.version}</span>
                        </div>
                    ) : device.profileRef ? (
                        <div className="font-mono text-xs text-status-warning">{device.profileRef}</div>
                    ) : (
                        <div className="text-muted-foreground">{t('device.profileNotAssigned')}</div>
                    )}
                    <div className="mt-0.5 text-xs text-muted-foreground">
                        {t('props.discovered', { method: t(`device.discovery.${device.discovery.method}`) })}
                    </div>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-2">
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
                    <Button variant="outline" size="sm" onClick={() => openDeviceDialog({ type: 'assign', deviceId })}>
                        <PackageSearch className="h-3.5 w-3.5" />
                        {device.profileRef ? t('device.changeProfile') : t('device.assignProfile')}
                    </Button>
                </div>

                {isModbus && profile && (
                    <Row icon={Binary} onClick={() => openDeviceDialog({ type: 'byteOrder', deviceId })} title={t('props.byteOrderChange')}>
                        <span className="flex-1">{t('device.byteOrder')}</span>
                        <span className="font-mono text-xs font-semibold">{formatByteOrder(getDeviceByteOrder(device, profile))}</span>
                        <span className="text-2xs text-muted-foreground">
                            {isByteOrderOverridden(device) ? t('device.byteOrder.custom') : t('device.byteOrder.fromProfile')}
                        </span>
                    </Row>
                )}

                {manuals.map((m) => (
                    <a
                        key={m.id}
                        href={catalogApi.manualUrl(profile!.code, m.id)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="-mx-2 mt-1 flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-accent"
                    >
                        <BookOpen className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate">{m.title || m.fileName}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{t('manual.forDevice')}</span>
                    </a>
                ))}
            </Section>

            {/* --- настройки устройства: копирование, шаблоны, пакетная, сверка --- */}
            {profile && (
                <Section title={t('props.section.settings')}>
                    <Row icon={ClipboardCopy} onClick={() => openDeviceDialog({ type: 'copy', deviceId })}>
                        {t('copy.button')}
                    </Row>
                    <Row icon={BookmarkPlus} onClick={() => openDeviceDialog({ type: 'saveTemplate', deviceId })}>
                        {t('template.menuSave')}
                    </Row>
                    <Row icon={FileInput} onClick={() => openDeviceDialog({ type: 'applyTemplate', deviceId })}>
                        {t('template.menuApply')}
                    </Row>
                    <Row icon={Layers} onClick={() => openDeviceDialog({ type: 'batch', deviceId, selection: [deviceId] })}>
                        {t('batch.menu')}
                    </Row>
                    <Row
                        icon={GitCompareArrows}
                        disabled={!connected}
                        title={offHint}
                        onClick={() => openDeviceDialog({ type: 'drift', deviceId })}
                    >
                        {t('drift.menu')}
                    </Row>
                </Section>
            )}

            {/* --- заметки --- */}
            <Section title={t('device.notes')} grow>
                <textarea
                    id="device-notes"
                    aria-label={t('device.notes')}
                    value={notes}
                    maxLength={10_000}
                    placeholder={t('device.notesPlaceholder')}
                    onChange={(e) => setNotes(e.target.value)}
                    onBlur={commitNotes}
                    rows={3}
                    className="w-full resize-y rounded-md border border-input bg-background px-2.5 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/25"
                />
            </Section>

            {menu && (
                <ContextMenu
                    x={menu.x}
                    y={menu.y}
                    items={[{ label: t('device.delete'), icon: Trash2, danger: true, onSelect: () => void remove() }]}
                    onClose={() => setMenu(null)}
                />
            )}
        </div>
    )
}

function Section({ title, grow, children }: { title: string; grow?: boolean; children: React.ReactNode }) {
    return (
        <section className={cn('border-t px-4 py-3', grow && 'flex-1')}>
            <h4 className="mb-2 text-xs font-medium text-muted-foreground">{title}</h4>
            {children}
        </section>
    )
}

/** Строка-действие раздела: значок, подпись, стрелка. */
function Row({
    icon: Icon,
    onClick,
    disabled,
    title,
    children,
}: {
    icon: LucideIcon
    onClick: () => void
    disabled?: boolean
    title?: string
    children: React.ReactNode
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            title={title}
            className="group -mx-2 mt-1 flex w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-45"
        >
            <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
            {children}
            <ChevronRight className="ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
        </button>
    )
}

function PanelIcon({
    label,
    onClick,
    expanded,
    children,
}: {
    label: string
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => void
    expanded?: boolean
    children: React.ReactNode
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={label}
            aria-haspopup={expanded === undefined ? undefined : 'menu'}
            aria-expanded={expanded}
            className="group/tip relative flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        >
            {children}
            <Tip label={label} side="bottom" />
        </button>
    )
}
