'use client'

import { useMemo, useState } from 'react'
import { Activity, Lightbulb, Loader2, RotateCcw } from 'lucide-react'
import { PROTOCOL_COLORS, PROTOCOL_INFO, describeLink, formatDeviceAddress, type EnvironmentKind } from '@core/models'
import { linkQuality, type LinkQuality, type LinkStatsSnapshot } from '@core/protocols/diagnostics'
import { runtimeApi } from '@lib/api'
import { getLines, useProjectStore } from '@lib/stores'
import { useErrorToast, useNow } from '@lib/hooks'
import { formatAgo } from '@lib/i18n/time'
import { cn } from '@lib/utils'
import { useTranslation, type TranslationKey } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'

interface DiagnosticsDialogProps {
    environmentId: string | null
    onClose: () => void
}

const NO_STATS: Record<string, LinkStatsSnapshot> = {}

export const QUALITY_TEXT: Record<LinkQuality, string> = {
    good: 'text-status-online',
    poor: 'text-status-warning',
    bad: 'text-status-error',
    unknown: 'text-muted-foreground',
}
const QUALITY_BAR: Record<LinkQuality, string> = {
    good: 'bg-status-online',
    poor: 'bg-status-warning',
    bad: 'bg-status-error',
    unknown: 'bg-muted-foreground/40',
}

type Problem = 'timeout' | 'frame' | 'link' | 'exception'

/** Сумма по устройствам линии; отклик — среднее, взвешенное по ответам. */
function totals(list: LinkStatsSnapshot[]) {
    const sum = (f: (s: LinkStatsSnapshot) => number) => list.reduce((n, s) => n + f(s), 0)
    const answered = sum((s) => s.ok + s.exceptions)
    const weighted = sum((s) => (s.avgMs ?? 0) * (s.ok + s.exceptions))
    return {
        requests: sum((s) => s.requests),
        answered,
        timeouts: sum((s) => s.timeouts),
        frame: sum((s) => s.frame),
        exceptions: sum((s) => s.exceptions),
        link: sum((s) => s.link),
        retries: sum((s) => s.retries),
        avgMs: answered > 0 ? Math.round(weighted / answered) : null,
        maxMs: list.reduce<number | null>((m, s) => (s.maxMs === null ? m : Math.max(m ?? 0, s.maxMs)), null),
    }
}

/** Главная беда линии — по ней подсказка; редкие сбои (меньше 2 % запросов) подсказки не стоят. */
function mainProblem(t: ReturnType<typeof totals>): Problem | null {
    const counts: Array<[Problem, number]> = [
        ['link', t.link],
        ['timeout', t.timeouts],
        ['frame', t.frame],
        ['exception', t.exceptions],
    ]
    const [problem, count] = counts.reduce((best, c) => (c[1] > best[1] ? c : best))
    return count > 0 && count >= t.requests * 0.02 ? problem : null
}

const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null)

/**
 * Диагностика линии: счётчики обмена по устройствам (RTU, TCP, BACnet/IP) — сколько запросов, ответов,
 * таймаутов, испорченных кадров, ошибок устройства и повторов, время ответа; подсказка по главной беде.
 * Счётчики приходят событием раз в 2 с, пока линия на связи.
 */
export function DiagnosticsDialog({ environmentId, onClose }: DiagnosticsDialogProps) {
    const { t, tp, locale } = useTranslation()
    const showError = useErrorToast()
    const now = useNow(5000)
    const project = useProjectStore((s) => s.project)
    const stats = useProjectStore((s) => (environmentId ? s.diagnostics[environmentId] : undefined)) ?? NO_STATS
    const [resetting, setResetting] = useState(false)

    const env = project?.environments.find((e) => e.id === environmentId) ?? null
    const devices = useMemo(() => {
        if (!project || !environmentId) return []
        const lines = getLines(project)
        return project.devices.filter((d) => lines.get(d.id) === environmentId)
    }, [project, environmentId])
    const sum = useMemo(() => totals(Object.values(stats)), [stats])
    const problem = mainProblem(sum)
    const kind = env?.kind as EnvironmentKind | undefined
    const answered = percent(sum.answered, sum.requests)

    async function reset() {
        if (!environmentId) return
        setResetting(true)
        try {
            await runtimeApi.resetDiagnostics(environmentId)
        } catch (e) {
            showError(e)
        } finally {
            setResetting(false)
        }
    }

    const hintKey = problem && kind ? ((problem === 'exception' ? 'diag.hint.exception' : `diag.hint.${problem}.${kind}`) as TranslationKey) : null
    const figures: Array<{ label: string; value: string; warn?: boolean; title?: string }> = [
        { label: t('diag.requests'), value: String(sum.requests) },
        { label: t('diag.answered'), value: answered === null ? '—' : `${answered} %`, warn: answered !== null && answered < 95 },
        { label: t('diag.timeouts'), value: String(sum.timeouts), warn: sum.timeouts > 0 },
        { label: t(kind === 'modbus-rtu' ? 'diag.frame.rtu' : 'diag.frame'), value: String(sum.frame), warn: sum.frame > 0 },
        { label: t('diag.exceptions'), value: String(sum.exceptions) },
        { label: t('diag.retries'), value: String(sum.retries) },
        {
            label: t('diag.latency'),
            value: sum.avgMs === null ? '—' : t('diag.latency.value', { avg: sum.avgMs, max: sum.maxMs ?? sum.avgMs }),
            title: t('diag.latency.hint'),
        },
    ]
    if (sum.link > 0) figures.splice(4, 0, { label: t('diag.link'), value: String(sum.link), warn: true })

    return (
        <Dialog open={environmentId !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-w-5xl">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Activity className="h-4 w-4 text-muted-foreground" />
                        {t('diag.title')}
                    </DialogTitle>
                    {env && (
                        <DialogDescription className="flex items-center gap-2">
                            <span className="h-2 w-2 rounded-full" style={{ background: PROTOCOL_COLORS[env.kind] }} />
                            {PROTOCOL_INFO[env.kind].label}
                            <span className="font-mono text-xs">{describeLink(env.link)}</span>
                        </DialogDescription>
                    )}
                </DialogHeader>

                <dl className="grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-px overflow-hidden rounded-md border bg-border">
                    {figures.map((f) => (
                        <div key={f.label} className="bg-card px-3 py-2" title={f.title}>
                            <dt className="truncate text-2xs text-muted-foreground">{f.label}</dt>
                            <dd className={cn('whitespace-nowrap text-base font-semibold tabular-nums', f.warn && 'text-status-warning')}>{f.value}</dd>
                        </div>
                    ))}
                </dl>

                {hintKey && (
                    <div className="flex items-start gap-2 rounded-md border border-status-warning/40 bg-status-warning/10 px-3 py-2 text-sm">
                        <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-status-warning" />
                        <span>{t(hintKey)}</span>
                    </div>
                )}

                <div className="max-h-[50vh] overflow-auto rounded-md border">
                    <table className="w-full text-sm">
                        <thead className="sticky top-0 bg-muted/80 text-left text-2xs text-muted-foreground backdrop-blur">
                            <tr>
                                <th className="px-3 py-1.5 font-medium">{t('diag.device')}</th>
                                <th className="px-2 py-1.5 font-medium">{t('diag.address')}</th>
                                <th className="px-2 py-1.5 font-medium">{t('diag.quality')}</th>
                                <th className="px-2 py-1.5 text-right font-medium">{t('diag.requests')}</th>
                                <th className="px-2 py-1.5 text-right font-medium">{t('diag.timeouts')}</th>
                                <th className="px-2 py-1.5 text-right font-medium">{t(kind === 'modbus-rtu' ? 'diag.frame.rtu' : 'diag.frame')}</th>
                                <th className="px-2 py-1.5 text-right font-medium">{t('diag.exceptions')}</th>
                                <th className="px-2 py-1.5 text-right font-medium">{t('diag.retries')}</th>
                                <th className="px-2 py-1.5 text-right font-medium" title={t('diag.latency.hint')}>
                                    {t('diag.latency')}
                                </th>
                                <th className="px-3 py-1.5 font-medium">{t('diag.lastError')}</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {devices.map((d) => {
                                const s = stats[d.id]
                                const quality = linkQuality(s)
                                const share = s && s.recent.total > 0 ? (s.recent.total - s.recent.failed) / s.recent.total : 0
                                const ago = s?.lastErrorAt ? formatAgo(s.lastErrorAt, now, t, tp, locale) : null
                                return (
                                    <tr key={d.id} className="align-top">
                                        <td className="max-w-48 truncate px-3 py-1.5 font-medium" title={d.name}>
                                            {d.name}
                                        </td>
                                        <td className="whitespace-nowrap px-2 py-1.5 font-mono text-xs text-muted-foreground">
                                            {env && d.address ? formatDeviceAddress(d.address, env) : '—'}
                                        </td>
                                        <td className="px-2 py-1.5">
                                            {s ? (
                                                <div className="flex items-center gap-2" title={t(`diag.quality.${quality}`)}>
                                                    <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
                                                        <div className={cn('h-full rounded-full', QUALITY_BAR[quality])} style={{ width: `${share * 100}%` }} />
                                                    </div>
                                                    <span className={cn('whitespace-nowrap text-xs tabular-nums', QUALITY_TEXT[quality])}>{Math.round(share * 100)} %</span>
                                                </div>
                                            ) : (
                                                <span className="text-xs text-muted-foreground">{t('diag.noExchange')}</span>
                                            )}
                                        </td>
                                        <Num value={s?.requests} />
                                        <Num value={s?.timeouts} warn />
                                        <Num value={s?.frame} warn />
                                        <Num value={s?.exceptions} />
                                        <Num value={s?.retries} />
                                        <td className="whitespace-nowrap px-2 py-1.5 text-right text-xs tabular-nums">
                                            {s?.avgMs != null ? t('diag.latency.value', { avg: s.avgMs, max: s.maxMs ?? s.avgMs }) : '—'}
                                        </td>
                                        <td className="max-w-72 px-3 py-1.5 text-xs text-muted-foreground">
                                            {s?.lastError ? (
                                                <span className="line-clamp-2" title={s.lastError}>
                                                    {ago && <span className="mr-1 text-foreground/70">{ago}:</span>}
                                                    {s.lastError}
                                                </span>
                                            ) : (
                                                '—'
                                            )}
                                        </td>
                                    </tr>
                                )
                            })}
                        </tbody>
                    </table>
                    {sum.requests === 0 && <p className="px-3 py-4 text-center text-sm text-muted-foreground">{t('diag.empty')}</p>}
                </div>

                <DialogFooter className="items-center sm:justify-between">
                    <p className="text-xs text-muted-foreground">{t('diag.since')}</p>
                    <div className="flex gap-2">
                        <Button variant="outline" onClick={() => void reset()} disabled={resetting || sum.requests === 0}>
                            {resetting ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                            {t('diag.reset')}
                        </Button>
                        <Button onClick={onClose}>{t('common.close')}</Button>
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

function Num({ value, warn }: { value: number | undefined; warn?: boolean }) {
    return (
        <td className={cn('px-2 py-1.5 text-right tabular-nums', warn && value ? 'text-status-warning' : value ? '' : 'text-muted-foreground')}>
            {value ?? '—'}
        </td>
    )
}
