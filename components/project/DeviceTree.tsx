'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Search, X } from 'lucide-react'
import {
    formatDeviceAddress,
    getDeviceAddressKey,
    type ProjectDevice,
    type ProjectEnvironment,
} from '@core/models'
import { EMPTY_RECORD, useEnvironment, useProjectStore } from '@lib/stores'
import { useNow } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { DeviceStatusLamp, describeIndicator, getIndicator } from './DeviceStatusLamp'

/** Поиск появляется, когда устройств больше этого числа. */
const FILTER_THRESHOLD = 6

interface DeviceTreeProps {
    onAdd: () => void
}

export function DeviceTree({ onAdd }: DeviceTreeProps) {
    const { t, tp } = useTranslation()
    const devices = useProjectStore((s) => s.project?.devices)
    const profiles = useProjectStore((s) => s.profiles)
    const selectedId = useProjectStore((s) => s.selectedDeviceId)
    const connectionEnabled = useProjectStore((s) => s.connection?.enabled ?? false)
    const env = useEnvironment()
    const now = useNow(5000)
    const [filter, setFilter] = useState('')

    const { active, disabled, ordered } = useMemo(() => {
        if (!devices || !env) return { active: [], disabled: [], ordered: [] }
        const query = filter.trim().toLowerCase()
        const matches = (d: ProjectDevice) => {
            if (!query) return true
            const p = d.profileRef ? profiles[d.profileRef] : undefined
            return [d.name, formatDeviceAddress(d.address, env), p?.vendor, p?.model].some((x) =>
                x?.toLowerCase().includes(query)
            )
        }
        const sorted = [...devices].sort((a, b) =>
            getDeviceAddressKey(a.address, env).localeCompare(getDeviceAddressKey(b.address, env), undefined, {
                numeric: true,
            })
        )
        const visible = sorted.filter(matches)
        const activeList = visible.filter((d) => d.enabled)
        const disabledList = visible.filter((d) => !d.enabled)
        return { active: activeList, disabled: disabledList, ordered: [...activeList, ...disabledList] }
    }, [devices, env, filter, profiles])

    if (!devices || !env) return null
    const total = devices.length

    /** Стрелки ↑↓ переключают устройство. */
    function handleKeyDown(e: React.KeyboardEvent) {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        if (ordered.length === 0) return
        e.preventDefault()
        const index = ordered.findIndex((d) => d.id === selectedId)
        const next =
            index < 0 ? 0 : e.key === 'ArrowDown' ? Math.min(ordered.length - 1, index + 1) : Math.max(0, index - 1)
        useProjectStore.getState().selectDevice(ordered[next].id)
    }

    const renderItem = (d: ProjectDevice) => (
        <DeviceTreeItem key={d.id} device={d} env={env} connectionEnabled={connectionEnabled} now={now} />
    )

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between px-3 pb-1 pt-3">
                <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {t('tree.title')}
                    {total > 0 && <span className="ml-1.5 normal-case tracking-normal">· {tp('count.devices', total)}</span>}
                </div>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onAdd} title={t('tree.add')}>
                    <Plus className="h-4 w-4" />
                </Button>
            </div>

            {total > FILTER_THRESHOLD && (
                <div className="relative px-3 pb-2">
                    <Search className="pointer-events-none absolute left-5 top-1/2 h-3.5 w-3.5 -translate-y-[60%] text-muted-foreground" />
                    <input
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                        placeholder={t('tree.filter')}
                        className="h-8 w-full rounded-md border bg-background pl-8 pr-8 text-sm outline-none focus:ring-1 focus:ring-ring"
                    />
                    {filter && (
                        <button
                            type="button"
                            onClick={() => setFilter('')}
                            className="absolute right-5 top-1/2 -translate-y-[60%] text-muted-foreground hover:text-foreground"
                            title={t('common.clear')}
                        >
                            <X className="h-3.5 w-3.5" />
                        </button>
                    )}
                </div>
            )}

            <div
                role="listbox"
                tabIndex={0}
                onKeyDown={handleKeyDown}
                className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 outline-none"
            >
                {total === 0 && <div className="px-2 py-6 text-center text-xs text-muted-foreground">{t('tree.empty')}</div>}
                {total > 0 && ordered.length === 0 && (
                    <div className="px-2 py-6 text-center text-xs text-muted-foreground">{t('tree.noMatches')}</div>
                )}

                <div className="space-y-0.5">{active.map(renderItem)}</div>

                {disabled.length > 0 && (
                    <>
                        <div className="px-2 pb-1 pt-4 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                            {t('tree.disabled')}
                        </div>
                        <div className="space-y-0.5">{disabled.map(renderItem)}</div>
                    </>
                )}
            </div>
        </div>
    )
}

// =============================================================================
// ЭЛЕМЕНТ
// =============================================================================

interface DeviceTreeItemProps {
    device: ProjectDevice
    env: ProjectEnvironment
    connectionEnabled: boolean
    now: number
}

function DeviceTreeItem({ device, env, connectionEnabled, now }: DeviceTreeItemProps) {
    const { t, tp, locale } = useTranslation()
    const live = useProjectStore((s) => s.devices[device.id])
    const selected = useProjectStore((s) => s.selectedDeviceId === device.id)
    const editCount = useProjectStore((s) => Object.keys(s.edits[device.id] ?? EMPTY_RECORD).length)
    const profile = useProjectStore((s) => (device.profileRef ? s.profiles[device.profileRef] : undefined))
    const ref = useRef<HTMLButtonElement>(null)

    useEffect(() => {
        if (selected) ref.current?.scrollIntoView({ block: 'nearest' })
    }, [selected])

    const kind = getIndicator(device, live, connectionEnabled)
    const stateText = describeIndicator(kind, live, t, tp, now, locale)
    const subtitle = profile
        ? `${profile.vendor} ${profile.model}`
        : device.profileRef ?? t('device.profileNotAssigned')

    return (
        <button
            ref={ref}
            type="button"
            role="option"
            aria-selected={selected}
            onClick={() => useProjectStore.getState().selectDevice(device.id)}
            title={`${device.name}\n${stateText}`}
            className={cn(
                'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors',
                selected ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/50',
                !device.enabled && 'opacity-60'
            )}
        >
            <DeviceStatusLamp kind={kind} />
            <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                    <span className="truncate text-sm">{device.name}</span>
                    <span className="ml-auto shrink-0 font-mono text-[11px] text-muted-foreground">
                        {formatDeviceAddress(device.address, env)}
                    </span>
                </div>
                <div className={cn('truncate text-xs text-muted-foreground', !profile && 'italic')}>{subtitle}</div>
            </div>
            {editCount > 0 && (
                <span
                    title={t('tree.editsBadge', { count: editCount })}
                    className="shrink-0 rounded bg-status-warning/20 px-1.5 text-[10px] font-medium text-status-warning"
                >
                    {editCount}
                </span>
            )}
        </button>
    )
}