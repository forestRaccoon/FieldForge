'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ChevronsDownUp, ChevronsUpDown, Hash, PencilLine, Rocket, Search, StarOff, X } from 'lucide-react'
import {
    PROTOCOL_INFO,
    SECTION_NAMES,
    getProtocolFamily,
    hasFamilyAddress,
    isReadable,
    isWritable,
    profileSupportsEnvironment,
    type Localized,
    type ParameterValue,
    type ProfileParameter,
    type SectionName,
} from '@core/models'
import type { ParameterView as ViewName } from '@core/runtime/types'
import { localize } from '@core/values'
import { runtimeApi } from '@lib/api'
import {
    confirmAction,
    findDevice,
    useDevice,
    useDeviceConnected,
    useDeviceEnvironment,
    useDeviceProfile,
    useDeviceProtocol,
    useProjectStore,
    useSimulated,
    useUIStore,
} from '@lib/stores'
import { useCtrlHotkey, useDeviceActions, useErrorToast, useNow } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation, type TranslationKey } from '@/messages'
import { Input } from '@components/ui/input'
import { Button } from '@components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@components/ui/tabs'
import { Tip } from '@components/ui/tip'
import { DeviceStatusLamp, describeIndicator, getIndicator, useFaultText } from '@components/project/DeviceStatusLamp'
import { openDeviceDialog } from '@components/project/DeviceDialogs'
import { DeviceBlocked, type BlockReason } from './DeviceBlocked'
import { ParameterContextProvider, type ParameterContextValue } from './ParameterContext'
import { GroupHeader } from './ParameterGroup'
import { ParameterRow, ROW_GRID } from './ParameterRow'
import { ParameterToolbar } from './ParameterToolbar'
import { cellState, matchesQuery, type DeviceCells } from './parameter-model'

const VIEWS: ViewName[] = [...SECTION_NAMES, 'favorites']

const VIEW_LABEL: Record<ViewName, TranslationKey> = {
    configuration: 'section.configuration',
    monitoring: 'section.monitoring',
    control: 'section.control',
    favorites: 'section.favorites',
}

/** Задержка обновления ключей авто-обновления при прокрутке: не дёргать драйвер на каждый кадр. */
const WATCH_KEYS_DELAY_MS = 300
const NO_KEYS: string[] = []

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

/**
 * Таблица — плоский список для виртуальной прокрутки: рисуются только строки на экране,
 * поэтому профили в тысячу параметров (ATV600) не тормозят даже со всеми раскрытыми группами.
 */
type ListItem =
    | { kind: 'group'; key: string; group: GroupData; collapseKey: string; collapsed: boolean }
    | { kind: 'title'; key: string; section: SectionName; count: number }
    | { kind: 'row'; key: string; parameter: ProfileParameter; section: SectionName; groupItem: number | null }

/** editedOnly — открыть сразу с фильтром «Только изменённые» (из панели устройства, со значка на схеме). */
export function ParameterView({ deviceId, editedOnly: initialEdited = false }: { deviceId: string; editedOnly?: boolean }) {
    const { t, tp, locale } = useTranslation()
    const device = useDevice(deviceId)
    const profile = useDeviceProfile(deviceId)
    const env = useDeviceEnvironment(deviceId)
    // Устройство вне линии показывает параметры своего протокола без обмена
    const protocolKind = useDeviceProtocol(deviceId)
    const live = useProjectStore((s) => s.devices[deviceId])
    const connected = useDeviceConnected(deviceId)
    const simulated = useSimulated() && connected
    const view = useProjectStore((s) => s.activeSection)
    // Автообновление — у устройства, а не у вкладки: при смене вкладки и в поиске опрашивается то, что на экране
    const watching = useProjectStore((s) => s.watch?.deviceId === deviceId)
    const addressFormat = useUIStore((s) => s.addressFormat)
    const toggleAddressFormat = useUIStore((s) => s.toggleAddressFormat)
    const collapsedGroups = useUIStore((s) => s.collapsedGroups)
    const favoriteKeys = device?.favorites ?? NO_KEYS
    const actions = useDeviceActions(deviceId)
    const showError = useErrorToast()
    const now = useNow(5000)
    const faultText = useFaultText(deviceId, locale)
    const [query, setQuery] = useState('')
    const [editedOnly, setEditedOnly] = useState(initialEdited)
    /** Группа, к которой прокрутить список после раскрытия (выбор слева). */
    const [jumpTo, setJumpTo] = useState<string | null>(null)
    // Ctrl+F — поиск параметра, а не поиск браузера по странице
    useCtrlHotkey('KeyF', () => (document.getElementById('parameter-search') as HTMLInputElement | null)?.select())
    const scrollRef = useRef<HTMLDivElement>(null)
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

    // Избранное — в порядке добавления; параметры, которых нет в профиле или для протокола, пропускаются
    const favorites = useMemo(() => {
        if (!data) return []
        const index = new Map<string, { parameter: ProfileParameter; section: SectionName }>()
        for (const s of SECTION_NAMES) for (const p of data[s].parameters) index.set(p.key, { parameter: p, section: s })
        return favoriteKeys.flatMap((k) => index.get(k) ?? [])
    }, [data, favoriteKeys])
    const favoriteSet = useMemo(() => new Set(favoriteKeys), [favoriteKeys])

    // Поиск и «Только изменённые» — по всем разделам сразу, с заголовком раздела над его строками
    const edits = cells.edits
    const search = useMemo(() => {
        const q = query.trim().toLowerCase()
        if ((!q && !editedOnly) || !data || !family) return null
        return SECTION_NAMES.map((section) => ({
            section,
            parameters: data[section].parameters.filter(
                (p) => (!q || matchesQuery(p, q, family, addressFormat)) && (!editedOnly || (edits !== undefined && p.key in edits))
            ),
        })).filter((r) => r.parameters.length > 0)
    }, [query, editedOnly, edits, data, family, addressFormat])

    const collapsePrefix = `${device?.profileRef}|`

    const items = useMemo<ListItem[]>(() => {
        if (!data) return []
        const row = (parameter: ProfileParameter, section: SectionName, groupItem: number | null): ListItem => ({
            kind: 'row',
            key: `r:${section}:${parameter.key}`,
            parameter,
            section,
            groupItem,
        })
        if (search) {
            return search.flatMap((r) => [
                { kind: 'title', key: `t:${r.section}`, section: r.section, count: r.parameters.length } as ListItem,
                ...r.parameters.map((p) => row(p, r.section, null)),
            ])
        }
        if (view === 'favorites') return favorites.map((f) => row(f.parameter, f.section, null))
        const out: ListItem[] = []
        for (const group of data[view].groups) {
            const collapseKey = `${collapsePrefix}${view}|${group.id}`
            // Группы раскрыты, пока их не свернули: слева есть список групп для перехода
            const collapsed = collapsedGroups[collapseKey] ?? false
            const at = out.length
            out.push({ kind: 'group', key: `g:${group.id}`, group, collapseKey, collapsed })
            if (!collapsed) for (const p of group.parameters) out.push(row(p, view, at))
        }
        return out
    }, [data, search, view, favorites, collapsedGroups, collapsePrefix])

    const virtualizer = useVirtualizer({
        count: items.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: (i) => (items[i]?.kind === 'row' ? 45 : 37),
        getItemKey: (i) => items[i]?.key ?? i,
        overscan: 6,
    })
    const virtualItems = virtualizer.getVirtualItems()

    // Группа выбрана слева: раскрыта — список прокручивается к её заголовку
    useEffect(() => {
        if (!jumpTo) return
        const index = items.findIndex((it) => it.kind === 'group' && it.group.id === jumpTo)
        if (index >= 0) virtualizer.scrollToIndex(index, { align: 'start' })
        setJumpTo(null)
    }, [jumpTo, items, virtualizer])

    // Авто-обновление опрашивает только читаемые параметры на экране
    const onScreenKeys = useMemo(
        () =>
            virtualItems.flatMap((v) => {
                const it = items[v.index]
                return it?.kind === 'row' && isReadable(it.parameter) ? [it.parameter.key] : []
            }),
        [virtualItems, items]
    )
    const onScreenSignature = JSON.stringify(onScreenKeys)
    useEffect(() => {
        if (!watching) return
        const keys = JSON.parse(onScreenSignature) as string[]
        const timer = setTimeout(() => {
            runtimeApi
                .setWatch({ deviceId, section: view, keys })
                .then(({ watch }) => useProjectStore.getState().applyEvent({ type: 'watch', watch }))
                .catch(() => undefined)
        }, WATCH_KEYS_DELAY_MS)
        return () => clearTimeout(timer)
    }, [watching, onScreenSignature, deviceId, view])

    // Избранное хранится в устройстве проекта: переносится вместе с файлом проекта и отменяется через «Отменить»
    const toggleFavorite = useCallback(
        (key: string) => {
            const current = findDevice(useProjectStore.getState().project, deviceId)?.favorites ?? []
            const favorites = current.includes(key) ? current.filter((k) => k !== key) : [...current, key]
            runtimeApi
                .patchDevice(deviceId, { favorites })
                .then(({ project }) => useProjectStore.getState().applyProject(project))
                .catch(showError)
        },
        [deviceId, showError]
    )

    async function clearFavorites() {
        const ok = await confirmAction({
            title: t('parameter.favoritesClear'),
            description: t('parameter.favoritesClearConfirm'),
            confirmText: t('parameter.favoritesClear'),
            destructive: true,
        })
        if (!ok) return
        try {
            const { project } = await runtimeApi.patchDevice(deviceId, { favorites: [] })
            useProjectStore.getState().applyProject(project)
        } catch (e) {
            showError(e)
        }
    }

    const simulate = useCallback(
        (key: string, value: ParameterValue) => void runtimeApi.simulate(deviceId, { key, value }).catch(showError),
        [deviceId, showError]
    )

    const context = useMemo<ParameterContextValue | null>(
        () =>
            family
                ? {
                      deviceId,
                      toggleFavorite,
                      family,
                      connected,
                      writing: actions.writing,
                      write: actions.write,
                      simulate: simulated ? simulate : null,
                  }
                : null,
        [deviceId, toggleFavorite, family, connected, actions.writing, actions.write, simulated, simulate]
    )

    const shown: ProfileParameter[] = useMemo(() => {
        if (search) return search.flatMap((r) => r.parameters)
        if (!data) return []
        return view === 'favorites' ? favorites.map((f) => f.parameter) : data[view].parameters
    }, [search, data, view, favorites])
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
    // ВКЛАДКИ И ГРУППЫ
    // ===========================================================================

    function changeView(next: ViewName) {
        useProjectStore.getState().setActiveSection(next)
    }

    const kind = getIndicator(device, live, connected, env !== null)
    const stateText = describeIndicator(kind, live, t, tp, now, locale, faultText)
    const section = view === 'favorites' ? null : data[view]
    const setGroups = (collapsed: boolean) =>
        section &&
        useUIStore.getState().setGroups(
            section.groups.map((g) => `${collapsePrefix}${view}|${g.id}`),
            collapsed
        )
    const editedIn = (parameters: ProfileParameter[]) => {
        if (!cells.edits) return 0
        let n = 0
        for (const p of parameters) if (p.key in cells.edits) n++
        return n
    }
    const groupHeader = (it: Extract<ListItem, { kind: 'group' }>) => (
        <GroupHeader
            id={it.group.id}
            name={it.group.name}
            count={it.group.parameters.length}
            edited={editedIn(it.group.parameters)}
            collapsed={it.collapsed}
            onToggle={() => useUIStore.getState().toggleGroup(it.collapseKey, false)}
        />
    )

    // Заголовок группы, ушедший за верх экрана, закреплён поверх списка
    const startIndex = virtualizer.range?.startIndex ?? 0
    const startItem = items[startIndex]
    const pinned = startItem?.kind === 'row' && startItem.groupItem !== null ? items[startItem.groupItem] : null

    const currentGroup =
        startItem?.kind === 'group' ? startItem.group.id : pinned?.kind === 'group' ? pinned.group.id : null
    const totalEdited = edits ? Object.keys(edits).length : 0

    const emptyText = editedOnly && !query.trim()
        ? t('parameter.editedEmpty')
        : search
        ? t('parameter.nothingFound')
        : view === 'favorites'
            ? t('parameter.favoritesEmpty')
            : t('parameter.emptySection')

    return (
        <ParameterContextProvider value={context}>
            <div className="flex h-full flex-col">
                {/* --- шапка: устройство и инструменты списка (справа — место под крестик окна) --- */}
                <div className="shrink-0 border-b px-4 pb-2.5 pt-3">
                    <div className="mb-2.5 flex items-center gap-3 pr-10">
                        <DeviceStatusLamp kind={kind} title={stateText} />
                        <div className="min-w-0 flex-1">
                            <h2 className="truncate font-semibold leading-snug">{device.name}</h2>
                            <p className="truncate text-xs text-muted-foreground" title={stateText}>
                                {profile.vendor} {profile.model} · v{profile.version} · {stateText.split('\n')[0]}
                            </p>
                        </div>
                        {profile.commissioning && (
                            <Button
                                variant="outline"
                                size="sm"
                                className="shrink-0"
                                onClick={() => openDeviceDialog({ type: 'commissioning', deviceId })}
                            >
                                <Rocket className="h-3.5 w-3.5" />
                                {t('commissioning.button')}
                            </Button>
                        )}
                        <Button
                            variant="outline"
                            size="sm"
                            className="shrink-0"
                            onClick={toggleAddressFormat}
                            title={t('parameter.addressFormat')}
                        >
                            <Hash className="h-3.5 w-3.5" />
                            <span className="font-mono text-xs">{addressFormat.toUpperCase()}</span>
                        </Button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <div className="relative w-full max-w-72">
                            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <Input
                                id="parameter-search"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
                                placeholder={t('parameter.search')}
                                className="pl-8 pr-8"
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
                            <Tabs value={view} onValueChange={(v) => changeView(v as ViewName)}>
                                <TabsList>
                                    {VIEWS.map((v) => (
                                        <ViewTab
                                            key={v}
                                            deviceId={deviceId}
                                            view={v}
                                            label={t(VIEW_LABEL[v])}
                                            parameters={v === 'favorites' ? favorites.map((f) => f.parameter) : data[v].parameters}
                                        />
                                    ))}
                                </TabsList>
                            </Tabs>
                        )}

                        <button
                            type="button"
                            aria-pressed={editedOnly}
                            onClick={() => setEditedOnly((v) => !v)}
                            title={t('parameter.editedOnlyHint')}
                            className={cn(
                                'flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm transition-colors',
                                editedOnly
                                    ? 'border-status-warning/60 bg-status-warning/15 text-foreground'
                                    : 'border-input text-muted-foreground hover:bg-accent hover:text-foreground'
                            )}
                        >
                            <PencilLine className={cn('h-3.5 w-3.5', totalEdited > 0 && 'text-status-warning')} />
                            {t('parameter.editedOnly')}
                            {totalEdited > 0 && <span className="font-mono text-xs text-status-warning">{totalEdited}</span>}
                        </button>

                        <div className="ml-auto flex items-center gap-0.5">
                            {!search && view === 'favorites' && favoriteKeys.length > 0 && (
                                <Button variant="ghost" size="sm" onClick={() => void clearFavorites()}>
                                    <StarOff className="h-3.5 w-3.5" />
                                    {t('parameter.favoritesClear')}
                                </Button>
                            )}
                            {!search && section && section.groups.length > 0 && (
                                <>
                                    <ListIcon label={t('parameter.expandAll')} onClick={() => setGroups(false)}>
                                        <ChevronsUpDown className="h-4 w-4" />
                                    </ListIcon>
                                    <ListIcon label={t('parameter.collapseAll')} onClick={() => setGroups(true)}>
                                        <ChevronsDownUp className="h-4 w-4" />
                                    </ListIcon>
                                </>
                            )}
                        </div>
                    </div>
                </div>

                <ParameterToolbar
                    deviceId={deviceId}
                    view={view}
                    searching={search !== null}
                    watchKeys={onScreenKeys}
                    readableKeys={readableKeys}
                    visibleKeys={visibleKeys}
                    hasWritable={hasWritable}
                    simulated={simulated}
                    connected={connected}
                    reading={actions.reading}
                    writing={actions.writing}
                    onRead={actions.read}
                    onWrite={async (keys) => {
                        // Регистры управления — команды пуска, задания частоты: запись может запустить двигатель
                        const control = new Set(data?.control.parameters.map((p) => p.key))
                        const commands = keys.filter((k) => control.has(k)).length
                        if (commands > 0 && !simulated) {
                            const ok = await confirmAction({
                                title: t('parameter.controlWriteTitle'),
                                description: t('parameter.controlWriteText', { count: commands }),
                                confirmText: t('parameter.write'),
                                destructive: true,
                            })
                            if (!ok) return false
                        }
                        return actions.write(keys)
                    }}
                />

                <div className="flex min-h-0 flex-1">
                    {/* --- группы раздела: переход к группе, число правок --- */}
                    {!search && section && section.groups.length > 1 && (
                        <nav aria-label={t('parameter.groups')} className="w-60 shrink-0 overflow-y-auto border-r bg-background/40 p-1.5">
                            {section.groups.map((g) => {
                                const edited = editedIn(g.parameters)
                                return (
                                    <button
                                        key={g.id}
                                        type="button"
                                        aria-current={currentGroup === g.id ? 'true' : undefined}
                                        onClick={() => {
                                            useUIStore.getState().setGroups([`${collapsePrefix}${view}|${g.id}`], false)
                                            setJumpTo(g.id)
                                        }}
                                        className={cn(
                                            'flex w-full items-center gap-2 rounded-[4px] px-2 py-1 text-left text-sm transition-colors',
                                            currentGroup === g.id ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                                        )}
                                    >
                                        <span className="w-9 shrink-0 font-mono text-2xs">{g.id}</span>
                                        <span className="min-w-0 flex-1 truncate">{localize(g.name, locale)}</span>
                                        {edited > 0 && <span className="shrink-0 font-mono text-2xs text-status-warning">{edited}</span>}
                                    </button>
                                )
                            })}
                        </nav>
                    )}

                    <div className="flex min-w-0 flex-1 flex-col">
                        {/* --- таблица: шапка вне прокрутки, место под полосу прокрутки зарезервировано с обеих сторон --- */}
                        <div
                            className={cn(
                                ROW_GRID,
                                'h-8 shrink-0 items-center overflow-y-hidden border-b bg-muted/60 px-4 text-xs font-medium text-muted-foreground [scrollbar-gutter:stable]'
                            )}
                        >
                            <span>{t('parameter.col.key')}</span>
                            <span>{t('parameter.col.address')}</span>
                            <span>{t('parameter.col.name')}</span>
                            <span>{t('parameter.col.value')}</span>
                        </div>

                        <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-auto [scrollbar-gutter:stable]">
                            {pinned?.kind === 'group' && (
                                <div className="sticky top-0 z-10 h-0 overflow-visible">{groupHeader(pinned)}</div>
                            )}

                            {items.length === 0 ? (
                                <div className="p-8 text-center text-sm text-muted-foreground">{emptyText}</div>
                            ) : (
                                <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
                                    {virtualItems.map((v) => {
                                        const it = items[v.index]
                                        return (
                                            <div
                                                key={v.key}
                                                data-index={v.index}
                                                ref={virtualizer.measureElement}
                                                className="absolute left-0 top-0 w-full"
                                                style={{ transform: `translateY(${v.start}px)` }}
                                            >
                                                {it.kind === 'group' ? (
                                                    groupHeader(it)
                                                ) : it.kind === 'title' ? (
                                                    <div className="flex items-center justify-between border-b bg-muted/40 px-4 py-1.5 text-xs font-medium">
                                                        <span>{t(VIEW_LABEL[it.section])}</span>
                                                        <span className="text-muted-foreground">{it.count}</span>
                                                    </div>
                                                ) : (
                                                    <ParameterRow
                                                        parameter={it.parameter}
                                                        section={it.section}
                                                        favorite={favoriteSet.has(it.parameter.key)}
                                                        {...cellState(cells, it.parameter.key)}
                                                    />
                                                )}
                                            </div>
                                        )
                                    })}
                                </div>
                            )}

                            {!search && section && section.hidden > 0 && (
                                <div className="px-4 py-3 text-xs text-muted-foreground">
                                    {tp('parameter.unavailable', section.hidden, { protocol })}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </ParameterContextProvider>
    )
}

function ListIcon({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={label}
            className="group/tip relative flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        >
            {children}
            <Tip label={label} side="bottom" />
        </button>
    )
}

// =============================================================================
// ВКЛАДКА (число параметров и правок)
// =============================================================================

interface ViewTabProps {
    deviceId: string
    view: ViewName
    label: string
    parameters: ProfileParameter[]
}

function ViewTab({ deviceId, view, label, parameters }: ViewTabProps) {
    const edited = useProjectStore((s) => {
        const edits = s.edits[deviceId]
        if (!edits) return 0
        let n = 0
        for (const p of parameters) if (p.key in edits) n++
        return n
    })
    const watching = useProjectStore((s) => s.watch?.deviceId === deviceId && s.watch.section === view)

    return (
        // Избранное доступно и пустым: на нём подсказка, как добавить параметры
        <TabsTrigger value={view} className="gap-1.5" disabled={parameters.length === 0 && view !== 'favorites'}>
            {watching && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-status-online" />}
            {label}
            <span className="font-mono text-2xs text-muted-foreground">{parameters.length}</span>
            {edited > 0 && <span className="rounded-[4px] bg-status-warning/20 px-1 font-mono text-2xs font-medium text-status-warning">{edited}</span>}
        </TabsTrigger>
    )
}
