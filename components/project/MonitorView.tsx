'use client'

import { memo } from 'react'
import { OctagonAlert, Star } from 'lucide-react'
import { PROTOCOL_COLORS, formatDeviceAddress, type ProjectEnvironment } from '@core/models'
import { getDeviceEnvironment, getLines, isLineUp, useDevice, useDeviceProfile, useProjectStore } from '@lib/stores'
import { useNow } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { getCardRows, type CardTone } from '@components/canvas/card-values'
import { lineLabel } from '@components/canvas/CommandPalette'
import { CATEGORY_ICONS, UnknownIcon } from '@components/canvas/icons'
import { DeviceStatusLamp, describeIndicator, getIndicator, useFaultText } from './DeviceStatusLamp'
import { openConfigure } from './DeviceDialogs'

/**
 * Монитор: плитки устройств по линиям — состояние, авария и избранное крупными цифрами (то же, что на карточке
 * схемы: первые три избранных опрашиваются вместе со статусом). Щелчок — свойства, двойной — параметры.
 */
export function MonitorView() {
    const { t } = useTranslation()
    const project = useProjectStore((s) => s.project)!
    const lines = getLines(project)
    const groups: Array<{ env: ProjectEnvironment | null; ids: string[] }> = [
        ...project.environments.map((env) => ({ env, ids: project.devices.filter((d) => lines.get(d.id) === env.id).map((d) => d.id) })),
        { env: null, ids: project.devices.filter((d) => !lines.has(d.id)).map((d) => d.id) },
    ].filter((g) => g.ids.length > 0)

    if (groups.length === 0) {
        return (
            <div className="flex h-full items-center justify-center bg-canvas p-6 text-center text-sm text-muted-foreground">
                {t('monitor.empty')}
            </div>
        )
    }

    return (
        <div className="h-full overflow-auto bg-canvas px-5 py-4">
            {groups.map((g) => (
                <section key={g.env?.id ?? 'detached'} className="mb-6">
                    <h2 className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
                        <span className="h-2 w-2 rounded-full" style={{ background: g.env ? PROTOCOL_COLORS[g.env.kind] : 'hsl(var(--muted-foreground))' }} />
                        {g.env ? lineLabel(g.env) : t('find.detached')}
                    </h2>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
                        {g.ids.map((id) => (
                            <MonitorTile key={id} id={id} />
                        ))}
                    </div>
                </section>
            ))}
        </div>
    )
}

const TONE: Record<CardTone, string> = {
    edit: 'text-status-warning',
    live: 'text-foreground',
    project: 'text-foreground/70',
    default: 'text-muted-foreground',
    none: 'text-muted-foreground',
}

const MonitorTile = memo(function MonitorTile({ id }: { id: string }) {
    const { t, tp, locale } = useTranslation()
    const device = useDevice(id)
    const profile = useDeviceProfile(id)
    const env = useProjectStore((s) => getDeviceEnvironment(s, id))
    const connected = useProjectStore((s) => (env ? isLineUp(s.connections[env.id]) : false))
    const live = useProjectStore((s) => s.devices[id])
    const values = useProjectStore((s) => s.values[id])
    const edits = useProjectStore((s) => s.edits[id])
    const selected = useProjectStore((s) => s.selectedDeviceId === id)
    const now = useNow(5000)
    const faultText = useFaultText(id, locale)

    if (!device) return null
    const kind = getIndicator(device, live, connected, env !== null)
    const stateText = describeIndicator(kind, live, t, tp, now, locale, faultText)
    const fault = kind === 'fault'
    const quiet = kind !== 'online' && kind !== 'running' && !fault
    const rows = profile ? getCardRows(profile, device, values, edits, connected && live?.link === 'online', locale) : []
    const Icon = profile ? CATEGORY_ICONS[profile.category] : UnknownIcon
    const writing = live?.writing ?? null

    return (
        <button
            type="button"
            onClick={() => useProjectStore.getState().selectDevice(id)}
            onDoubleClick={() => openConfigure(id)}
            title={stateText}
            className={cn(
                'relative flex min-h-[9.5rem] flex-col overflow-hidden rounded-lg border bg-card py-3 pl-4 pr-3 text-left shadow-sm transition-colors',
                'hover:border-foreground/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70',
                selected ? 'border-primary ring-2 ring-primary/25' : fault ? 'border-status-error ring-2 ring-status-error/20' : 'border-border',
                !device.enabled && 'opacity-60'
            )}
        >
            {env && <span className="absolute inset-y-0 left-0 w-1" style={{ background: PROTOCOL_COLORS[env.kind] }} />}
            <div className="flex items-start gap-2">
                <Icon className={cn('h-9 w-7 shrink-0', quiet ? 'text-muted-foreground/60' : 'text-foreground/75')} />
                <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold leading-5">{device.name}</div>
                    <div className="truncate text-2xs text-muted-foreground">
                        {[profile?.model, env && device.address ? formatDeviceAddress(device.address, env) : null].filter(Boolean).join(' · ')}
                    </div>
                    <div className={cn('mt-1 flex items-center gap-1.5 text-2xs', fault ? 'font-medium text-status-error' : 'text-muted-foreground')}>
                        <DeviceStatusLamp kind={kind} />
                        <span className="truncate">{stateText.split('\n')[0]}</span>
                    </div>
                </div>
            </div>

            {fault && (
                <div className="mt-2 flex items-center gap-1.5 rounded-md bg-status-error/15 px-2 py-1 text-xs font-medium text-status-error">
                    <OctagonAlert className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{faultText ?? t('canvas.card.fault')}</span>
                </div>
            )}

            {rows.length > 0 ? (
                <dl className="mt-2 grid grid-cols-1 gap-1.5">
                    {rows.map((r) => (
                        <div key={r.key} title={r.name} className="flex items-baseline justify-between gap-3">
                            <dt className="min-w-0 truncate text-xs text-muted-foreground">{r.label}</dt>
                            <dd className={cn('shrink-0 text-lg font-semibold leading-6 tabular-nums', r.mono && 'font-mono', TONE[r.tone])}>{r.text}</dd>
                        </div>
                    ))}
                </dl>
            ) : (
                <p className="mt-auto flex items-center gap-1.5 pt-3 text-2xs text-muted-foreground">
                    <Star className="h-3 w-3 shrink-0" />
                    {t('monitor.noFavorites')}
                </p>
            )}

            {writing && (
                <span className="absolute inset-x-0 bottom-0 h-[3px] bg-primary/15">
                    <span
                        className="block h-full bg-primary transition-[width] duration-200"
                        style={{ width: `${Math.max(4, (writing.done / Math.max(1, writing.total)) * 100)}%` }}
                    />
                </span>
            )}
        </button>
    )
})
