'use client'

import { useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { ChevronsDownUp, ChevronsUpDown, Hash, Search, X } from 'lucide-react'
import {
    PROTOCOL_INFO,
    SECTION_NAMES,
    getProtocolFamily,
    hasFamilyAddress,
    isReadable,
    isWritable,
    profileSupportsEnvironment,
    type Localized,
    type ProfileParameter,
    type SectionName,
} from '@core/models'
import { runtimeApi } from '@lib/api'
import {
    findDevice,
    useDevice,
    useDeviceConnected,
    useDeviceEnvironment,
    useDeviceProfile,
    useDeviceProtocol,
    useProjectStore,
    useUIStore,
} from '@lib/stores'
import { useDeviceActions, useNow } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation, type TranslationKey } from '@/messages'
import { Input } from '@components/ui/input'
import { Button } from '@components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@components/ui/tabs'
import { DeviceStatusLamp, describeIndicator, getIndicator } from '@components/project/DeviceStatusLamp'
import { DeviceBlocked, type BlockReason } from './DeviceBlocked'
import { ParameterContextProvider, type ParameterContextValue } from './ParameterContext'
import { ParameterGroup } from './ParameterGroup'
import { ParameterRow, ROW_GRID } from './ParameterRow'
import { ParameterToolbar } from './ParameterToolbar'
import { cellState, matchesQuery, type DeviceCells } from './parameter-model'

/** Найденного сверх этого не рисуем: на профилях в тысячу параметров (ATV600) интерфейс замирает. */
const MAX_SEARCH_ROWS = 200

const SECTION_LABEL: Record<SectionName, TranslationKey> = {
    configuration: 'section.configuration',
    monitoring: 'section.monitoring',
    communication: 'section.communication',
}

interface GroupData {
    id: string
    name: Localized
    parameters: ProfileParameter[]
}

interface SectionData {
    groups: GroupData[]
    parameters: ProfileParameter[]
    hidden: number
}

export function ParameterView({ deviceId }: { deviceId: string }) {
    const { t, tp, locale } = useTranslation()
    const device = useDevice(deviceId)
    const profile = useDeviceProfile(deviceId)
    const env = useDeviceEnvironment(deviceId)
    // Устройство вне линии показывает параметры своего протокола без обмена
    const protocolKind = useDeviceProtocol(deviceId)
    const live = useProjectStore((s) => s.devices[deviceId])
    const connected = useDeviceConnected(deviceId)
    const activeSection = useProjectStore((s) => s.activeSection)
    const addressFormat = useUIStore((s) => s.addressFormat)
    const toggleAddressFormat = useUIStore((s) => s.toggleAddressFormat)
    const actions = useDeviceActions(deviceId)
    const now = useNow(5000)
    const [query, setQuery] = useState('')
    // Одна подписка на всю таблицу: перерисовка, только если сменился какой-то из словарей устройства
    const cells: DeviceCells = useProjectStore(
        useShallow((s) => ({
            edits: s.edits[deviceId],
            values: s.values[deviceId],
            sent: s.sent[deviceId],
            errors: s.valueErrors[deviceId],
            stored: findDevice(s.project, deviceId)?.values,
            running: s.devices[deviceId]?.run === 'running',
        }))
    )

    // Уход со страницы или смена устройства — автообновление этого устройства выключается
    useEffect(() => {
        return () => {
            const w = useProjectStore.getState().watch
            if (w?.deviceId === deviceId) {
                useProjectStore.getState().applyEvent({ type: 'watch', watch: null })
                void runtimeApi.clearWatch().catch(() => undefined)
            }
        }
    }, [deviceId])

    const family = protocolKind ? getProtocolFamily(protocolKind) : null

    // Параметры по разделам и группам; без адреса для текущего протокола — скрыты
    const data = useMemo(() => {
        if (!profile || !family) return null
        const sections = {} as Record<SectionName, SectionData>
        for (const s of SECTION_NAMES) {
            const all = profile[s].parameters
            const visible = all.filter((p) => hasFamilyAddress(p, family))
            const groups = profile[s].groups
                .map((g) => ({ id: g.id, name: g.name, parameters: visible.filter((p) => p.group === g.id) }))
                .filter((g) => g.parameters.length > 0)
            sections[s] = { groups, parameters: visible, hidden: all.length - visible.length }
        }
        return sections
    }, [profile, family])

    const search = useMemo(() => {
        const q = query.trim().toLowerCase()
        if (!q || !data || !family) return null
        return SECTION_NAMES.map((section) => ({
            section,
            parameters: data[section].parameters.filter((p) => matchesQuery(p, q, family, addressFormat)),
        })).filter((r) => r.parameters.length > 0)
    }, [query, data, family, addressFormat])

    // Найденное сверх предела не рисуется: «а» в профиле ATV600 находит почти всё
    const searchShown = useMemo(() => {
        if (!search) return null
        let left = MAX_SEARCH_ROWS
        return search
            .map((r) => {
                const parameters = r.parameters.slice(0, Math.max(0, left))
                left -= parameters.length
                return { ...r, parameters }
            })
            .filter((r) => r.parameters.length > 0)
    }, [search])

    const context = useMemo<ParameterContextValue | null>(
        () =>
            family
                ? { deviceId, family, connected, writing: actions.writing, write: actions.write }
                : null,
        [deviceId, family, connected, actions.writing, actions.write]
    )

    const shown: ProfileParameter[] = useMemo(() => {
        if (search) return search.flatMap((r) => r.parameters)
        return data ? data[activeSection].parameters : []
    }, [search, data, activeSection])
    const visibleKeys = useMemo(() => shown.map((p) => p.key), [shown])
    const readableKeys = useMemo(() => shown.filter(isReadable).map((p) => p.key), [shown])
    const hasWritable = useMemo(() => shown.some(isWritable), [shown])

    // ===========================================================================
    // ПРОВЕРКИ
    // ===========================================================================

    if (!device || !protocolKind || !context) return null

    const profileState =
        live?.profileState ??
        (!device.profileRef
            ? 'none'
            : !profile
                ? 'missing'
                : profileSupportsEnvironment(profile, { kind: protocolKind })
                    ? 'ok'
                    : 'unsupported')
    const blocked: BlockReason | null = !device.enabled ? 'disabled' : profileState === 'ok' ? null : profileState
    const protocol = PROTOCOL_INFO[protocolKind].label

    if (blocked || !profile || !data) {
        return (
            <DeviceBlocked
                deviceId={deviceId}
                reason={blocked ?? 'missing'}
                profileRef={device.profileRef}
                protocol={protocol}
                connected={connected}
            />
        )
    }

    // ===========================================================================
    // РАЗДЕЛЫ
    // ===========================================================================

    function changeSection(section: SectionName) {
        const w = useProjectStore.getState().watch
        if (w?.deviceId === deviceId && w.section !== section) {
            useProjectStore.getState().applyEvent({ type: 'watch', watch: null })
            void runtimeApi.clearWatch().catch(() => undefined)
        }
        useProjectStore.getState().setActiveSection(section)
    }

    const kind = getIndicator(device, live, connected, env !== null)
    const stateText = describeIndicator(kind, live, t, tp, now, locale)
    const section = data[activeSection]
    const collapsePrefix = `${device.profileRef}|`
    const groupKeys = section.groups.map((g) => `${collapsePrefix}${activeSection}|${g.id}`)
    const setGroups = (collapsed: boolean) => useUIStore.getState().setGroups(groupKeys, collapsed)

    return (
        <ParameterContextProvider value={context}>
            <div className="flex h-full flex-col">
                {/* --- шапка устройства --- */}
                <div className="shrink-0 border-b bg-card px-4 pb-2 pt-3">
                    <div className="mb-3 flex items-start gap-3">
                        <DeviceStatusLamp kind={kind} title={stateText} className="mt-1" />
                        <div className="min-w-0 flex-1">
                            <h2 className="truncate font-medium">{device.name}</h2>
                            <p className="truncate text-xs text-muted-foreground" title={stateText}>
                                {profile.vendor} {profile.model} · v{profile.version} · {stateText.split('\n')[0]}
                            </p>
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-8 shrink-0 px-2"
                            onClick={toggleAddressFormat}
                            title={t('parameter.addressFormat')}
                        >
                            <Hash className="h-3.5 w-3.5" />
                            <span className="font-mono text-xs">{addressFormat.toUpperCase()}</span>
                        </Button>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                        <div className="relative w-full max-w-xs">
                            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <Input
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
                                placeholder={t('parameter.search')}
                                className="h-8 pl-8 pr-8 text-sm"
                            />
                            {query && (
                                <button
                                    type="button"
                                    onClick={() => setQuery('')}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                                    title={t('parameter.clearSearch')}
                                >
                                    <X className="h-3.5 w-3.5" />
                                </button>
                            )}
                        </div>

                        {search ? (
                            <span className="text-xs text-muted-foreground">
                                {t('parameter.searchScope')} · {t('parameter.found', { count: shown.length })}
                            </span>
                        ) : (
                            <Tabs value={activeSection} onValueChange={(v) => changeSection(v as SectionName)}>
                                <TabsList>
                                    {SECTION_NAMES.map((s) => (
                                        <SectionTab
                                            key={s}
                                            deviceId={deviceId}
                                            section={s}
                                            label={t(SECTION_LABEL[s])}
                                            parameters={data[s].parameters}
                                        />
                                    ))}
                                </TabsList>
                            </Tabs>
                        )}

                        {!search && section.groups.length > 0 && (
                            <div className="ml-auto flex gap-1">
                                <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => setGroups(false)}>
                                    <ChevronsUpDown className="h-3.5 w-3.5" />
                                    {t('parameter.expandAll')}
                                </Button>
                                <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => setGroups(true)}>
                                    <ChevronsDownUp className="h-3.5 w-3.5" />
                                    {t('parameter.collapseAll')}
                                </Button>
                            </div>
                        )}
                    </div>
                </div>

                <ParameterToolbar
                    deviceId={deviceId}
                    section={activeSection}
                    searching={search !== null}
                    readableKeys={readableKeys}
                    visibleKeys={visibleKeys}
                    hasWritable={hasWritable}
                    connected={connected}
                    reading={actions.reading}
                    writing={actions.writing}
                    onRead={actions.read}
                    onWrite={(keys) => actions.write(keys)}
                />

                {/* --- таблица --- */}
                <div className="min-h-0 flex-1 overflow-auto">
                    <div
                        className={cn(
                            ROW_GRID,
                            'sticky top-0 z-10 h-8 items-center border-b bg-muted/80 px-4 text-[11px] font-medium uppercase tracking-wide text-muted-foreground backdrop-blur'
                        )}
                    >
                        <span>{t('parameter.col.key')}</span>
                        <span>{t('parameter.col.address')}</span>
                        <span>{t('parameter.col.name')}</span>
                        <span>{t('parameter.col.value')}</span>
                    </div>

                    {search ? (
                        search.length === 0 ? (
                            <div className="p-8 text-center text-sm text-muted-foreground">{t('parameter.nothingFound')}</div>
                        ) : (
                            searchShown!.map((r) => (
                                <div key={r.section}>
                                    <div className="flex items-center justify-between border-b bg-muted/40 px-4 py-1.5 text-xs font-medium uppercase tracking-wide">
                                        <span>{t(SECTION_LABEL[r.section])}</span>
                                        <span className="text-muted-foreground">{r.parameters.length}</span>
                                    </div>
                                    {r.parameters.map((p) => (
                                        <ParameterRow key={p.key} parameter={p} section={r.section} {...cellState(cells, p.key)} />
                                    ))}
                                </div>
                            ))
                        )
                    ) : section.groups.length === 0 ? (
                        <div className="p-8 text-center text-sm text-muted-foreground">{t('parameter.emptySection')}</div>
                    ) : (
                        section.groups.map((g) => (
                            <ParameterGroup
                                key={g.id}
                                id={g.id}
                                name={g.name}
                                parameters={g.parameters}
                                section={activeSection}
                                collapseKey={`${collapsePrefix}${activeSection}|${g.id}`}
                                defaultCollapsed
                                cells={cells}
                            />
                        ))
                    )}

                    {search && shown.length > MAX_SEARCH_ROWS && (
                        <div className="px-4 py-3 text-xs text-muted-foreground">
                            {t('parameter.searchLimited', { shown: MAX_SEARCH_ROWS, count: shown.length })}
                        </div>
                    )}

                    {!search && section.hidden > 0 && (
                        <div className="px-4 py-3 text-xs text-muted-foreground">
                            {tp('parameter.unavailable', section.hidden, { protocol })}
                        </div>
                    )}
                </div>
            </div>
        </ParameterContextProvider>
    )
}

// =============================================================================
// ВКЛАДКА РАЗДЕЛА (число параметров и правок)
// =============================================================================

interface SectionTabProps {
    deviceId: string
    section: SectionName
    label: string
    parameters: ProfileParameter[]
}

function SectionTab({ deviceId, section, label, parameters }: SectionTabProps) {
    const edited = useProjectStore((s) => {
        const edits = s.edits[deviceId]
        if (!edits) return 0
        let n = 0
        for (const p of parameters) if (p.key in edits) n++
        return n
    })
    const watching = useProjectStore((s) => s.watch?.deviceId === deviceId && s.watch.section === section)

    return (
        <TabsTrigger value={section} className="gap-1.5" disabled={parameters.length === 0}>
            {watching && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-status-online" />}
            {label}
            <span className="text-[10px] text-muted-foreground">{parameters.length}</span>
            {edited > 0 && (
                <span className="rounded bg-status-warning/20 px-1 text-[10px] font-medium text-status-warning">{edited}</span>
            )}
        </TabsTrigger>
    )
}