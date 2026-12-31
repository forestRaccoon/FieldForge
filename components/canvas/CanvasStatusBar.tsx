'use client'

import { useMemo } from 'react'
import { OctagonAlert, PencilLine, Unplug } from 'lucide-react'
import { getDriftCount, getLines, isLineUp, useProjectStore, type ProjectState } from '@lib/stores'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'

interface Summary {
    lines: number
    linesUp: number
    /** Линии в ошибке (порт не открылся, сеть недоступна) и устройства на них. */
    lineErrors: number
    onErrorLines: string[]
    /** Включённые устройства на линиях, которые сейчас подключены. */
    watched: number
    online: string[]
    offline: string[]
    fault: string[]
    unwritten: string[]
    drift: string[]
}

/** Сводка строкой: панель перерисовывается, только когда меняются сами множества, а не от каждого опроса. */
function summarize(s: ProjectState): string {
    const project = s.project
    if (!project || project.devices.length === 0) return ''
    const lines = getLines(project)
    const sum: Summary = {
        lines: project.environments.length,
        linesUp: project.environments.filter((e) => isLineUp(s.connections[e.id])).length,
        lineErrors: 0,
        onErrorLines: [],
        watched: 0,
        online: [],
        offline: [],
        fault: [],
        unwritten: [],
        drift: [],
    }
    const errorLines = new Set(
        project.environments.filter((e) => isLineUp(s.connections[e.id]) && s.connections[e.id]?.state === 'error').map((e) => e.id)
    )
    sum.lineErrors = errorLines.size
    for (const d of project.devices) {
        if (errorLines.has(lines.get(d.id) ?? '')) sum.onErrorLines.push(d.id)
        if (Object.keys(s.edits[d.id] ?? {}).length > 0) sum.unwritten.push(d.id)
        if (getDriftCount(s, d.id) > 0) sum.drift.push(d.id)
        const envId = lines.get(d.id)
        if (!envId || !d.enabled || !isLineUp(s.connections[envId])) continue
        sum.watched++
        const live = s.devices[d.id]
        if (live?.link === 'online') sum.online.push(d.id)
        else if (live?.link === 'offline') sum.offline.push(d.id)
        if (live?.fault) sum.fault.push(d.id)
    }
    return JSON.stringify(sum)
}

/**
 * Строка состояния схемы (слева сверху): сколько устройств на связи, без ответа, в аварии, с незаписанными
 * правками и расхождениями. Щелчок по счётчику выделяет эти устройства и показывает их на экране.
 */
export function CanvasStatusBar({ onPick }: { onPick: (ids: string[]) => void }) {
    const { t, tp } = useTranslation()
    const key = useProjectStore(summarize)
    const sum = useMemo(() => (key ? (JSON.parse(key) as Summary) : null), [key])
    if (!sum) return null

    return (
        <div
            role="group"
            aria-label={t('canvas.status.label')}
            className="absolute left-3 top-3 z-10 flex items-center gap-0.5 rounded-lg border bg-card p-1 text-xs shadow-float"
        >
            {sum.linesUp === 0 ? (
                <span title={t('canvas.status.offHint')} className="flex h-7 items-center gap-1.5 px-2 text-muted-foreground">
                    <Unplug className="h-3.5 w-3.5" />
                    {t('canvas.status.off')}
                </span>
            ) : (
                <Segment
                    ids={sum.online}
                    onPick={onPick}
                    hint={t('canvas.status.onlineHint', { count: sum.online.length, total: sum.watched })}
                    className="text-foreground"
                >
                    <span
                        className={cn(
                            'h-2 w-2 rounded-full',
                            sum.online.length === sum.watched && sum.watched > 0 ? 'bg-status-online' : 'bg-status-unknown'
                        )}
                    />
                    {t('canvas.status.online', { count: sum.online.length, total: sum.watched })}
                </Segment>
            )}
            {sum.lineErrors > 0 && (
                <Segment ids={sum.onErrorLines} onPick={onPick} hint={t('canvas.status.lineErrorHint')} className="text-status-error">
                    <Unplug className="h-3.5 w-3.5" />
                    {tp('canvas.status.lineError', sum.lineErrors)}
                </Segment>
            )}
            {sum.offline.length > 0 && (
                <Segment ids={sum.offline} onPick={onPick} hint={t('canvas.status.offlineHint')} className="text-status-error">
                    <span className="h-2 w-2 rounded-full bg-status-error" />
                    {t('canvas.status.offline', { count: sum.offline.length })}
                </Segment>
            )}
            {sum.fault.length > 0 && (
                <Segment ids={sum.fault} onPick={onPick} hint={t('canvas.status.faultHint')} className="font-medium text-status-error">
                    <OctagonAlert className="h-3.5 w-3.5" />
                    {tp('canvas.status.fault', sum.fault.length)}
                </Segment>
            )}
            {sum.unwritten.length > 0 && (
                <Segment ids={sum.unwritten} onPick={onPick} hint={t('canvas.status.unwrittenHint')} className="text-status-warning">
                    <PencilLine className="h-3.5 w-3.5" />
                    {t('canvas.status.unwritten', { count: sum.unwritten.length })}
                </Segment>
            )}
            {sum.drift.length > 0 && (
                <Segment ids={sum.drift} onPick={onPick} hint={t('canvas.status.driftHint')} className="text-status-warning">
                    <span className="font-mono leading-none">≠</span>
                    {tp('canvas.status.drift', sum.drift.length)}
                </Segment>
            )}
        </div>
    )
}

function Segment({
    ids,
    onPick,
    hint,
    className,
    children,
}: {
    ids: string[]
    onPick: (ids: string[]) => void
    hint: string
    className?: string
    children: React.ReactNode
}) {
    return (
        <button
            type="button"
            disabled={ids.length === 0}
            onClick={() => onPick(ids)}
            title={hint}
            className={cn(
                'flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2 tabular-nums transition-colors hover:bg-accent',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70 disabled:pointer-events-none',
                className
            )}
        >
            {children}
        </button>
    )
}
