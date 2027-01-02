'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { FileSpreadsheet, Loader2, Printer } from 'lucide-react'
import { PROTOCOL_INFO, describeLink } from '@core/models'
import type { WriteJournalEntry } from '@core/projects/WriteJournal'
import { formatValue, localize } from '@core/values'
import { runtimeApi, saveBlob } from '@lib/api'
import { getDeviceParameter, getDeviceProfile, getLines, isLineUp, useProjectStore, useSimulated, useUIStore } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { describeError } from '@lib/i18n/errors'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@components/ui/dialog'
import { buildReport, toCsv, type ReportStatus } from './report'

/** В акт — последние записи журнала: длинная наладка не должна давать десятки страниц. */
const JOURNAL_SHOWN = 300

const STATUS_CLASS: Record<ReportStatus, string> = {
    written: 'text-emerald-700',
    matches: 'text-emerald-700',
    unwritten: 'text-amber-700',
    differs: 'text-red-700',
    unknown: 'text-neutral-500',
}

/**
 * Акт ПНР: линии, устройства, настроенные параметры с состоянием (записано / не записано / расходится)
 * и журнал записи. Лист белый в обеих темах — так он и печатается; «CSV» — та же таблица параметров для Excel.
 */
export function ReportDialog() {
    const { t, locale } = useTranslation()
    const showError = useErrorToast()
    const open = useUIStore((s) => s.reportOpen)
    const simulated = useSimulated()
    const project = useProjectStore((s) => s.project)
    const edits = useProjectStore((s) => s.edits)
    const live = useProjectStore((s) => s.values)
    const states = useProjectStore((s) => s.devices)
    const connections = useProjectStore((s) => s.connections)
    const [journal, setJournal] = useState<WriteJournalEntry[] | null>(null)
    const sheetRef = useRef<HTMLElement>(null)

    useEffect(() => {
        if (!open) return
        setJournal(null)
        runtimeApi
            .journal()
            .then((r) => setJournal(r.entries))
            .catch((e) => {
                showError(e)
                setJournal([])
            })
    }, [open, showError])

    const report = useMemo(() => {
        if (!project || !journal || simulated) return null
        const s = useProjectStore.getState()
        return buildReport({
            project,
            lines: getLines(project),
            profileOf: (id) => getDeviceProfile(s, id),
            edits,
            live,
            journal,
            locale,
        })
    }, [project, journal, edits, live, locale, simulated])

    if (!project) return null
    const close = () => useUIStore.getState().setReportOpen(false)
    const now = new Date()
    const date = now.toLocaleDateString(locale)
    const time = (iso: string) =>
        new Date(iso).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    const lines = getLines(project)

    function exportCsv() {
        if (!report || !project) return
        const header = ['report.col.device', 'report.col.model', 'report.col.address', 'report.col.parameter', 'report.col.value', 'report.col.unit', 'report.col.onDevice', 'report.col.state', 'report.col.writtenAt'] as const
        const table = [header.map((k) => t(k))]
        for (const d of report) {
            for (const r of d.rows) {
                table.push([
                    d.device.name,
                    d.profile ? `${d.profile.vendor} ${d.profile.model}` : '',
                    d.address,
                    r.name,
                    r.value,
                    r.unit,
                    r.device ?? '',
                    t(`report.status.${r.status}`),
                    r.writtenAt ? new Date(r.writtenAt).toLocaleString(locale) : '',
                ])
            }
        }
        saveBlob(new Blob([toCsv(table)], { type: 'text/csv;charset=utf-8' }), `${project.meta.name} — ${t('report.file')}.csv`)
    }

    const journalShown = (journal ?? []).slice(-JOURNAL_SHOWN)
    const deviceName = new Map(project.devices.map((d) => [d.id, d.name]))

    return (
        <Dialog open={open} onOpenChange={(o) => !o && close()}>
            <DialogContent className="flex h-[92vh] max-w-none flex-col gap-0 p-0 sm:max-w-5xl">
                <div className="flex items-center gap-2 border-b px-4 py-3 pr-12">
                    <div className="min-w-0 flex-1">
                        <DialogTitle>{t('report.title')}</DialogTitle>
                        <DialogDescription className="truncate">{t('report.text')}</DialogDescription>
                    </div>
                    <Button variant="outline" size="sm" onClick={exportCsv} disabled={!report}>
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        CSV
                    </Button>
                    <Button size="sm" onClick={() => sheetRef.current && void printSheet(sheetRef.current, project.meta.name)} disabled={!report}>
                        <Printer className="h-3.5 w-3.5" />
                        {t('report.print')}
                    </Button>
                </div>

                <div className="min-h-0 flex-1 overflow-auto bg-muted/40 p-4">
                    {simulated ? (
                        <p className="py-16 text-center text-sm text-muted-foreground">{t('simulation.report')}</p>
                    ) : !report ? (
                        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            {t('app.loading')}
                        </div>
                    ) : (
                        <article
                            ref={sheetRef}
                            className="mx-auto w-full max-w-[210mm] bg-white px-10 py-9 text-[12px] leading-snug text-neutral-900 shadow-sm"
                        >
                            <header className="border-b-2 border-neutral-900 pb-3">
                                <h1 className="text-[18px] font-semibold">{t('report.heading')}</h1>
                                <div className="mt-1 flex justify-between gap-4 text-neutral-600">
                                    <span>{t('report.project', { name: project.meta.name })}</span>
                                    <span>{date}</span>
                                </div>
                            </header>

                            <h2 className={H2}>{t('report.lines')}</h2>
                            {project.environments.length === 0 ? (
                                <p className="text-neutral-500">{t('report.noLines')}</p>
                            ) : (
                                <table className={TABLE}>
                                    <thead>
                                        <tr>
                                            <th className={TH}>{t('report.col.line')}</th>
                                            <th className={TH}>{t('report.col.channel')}</th>
                                            <th className={cn(TH, 'text-right')}>{t('report.col.devices')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {project.environments.map((env) => (
                                            <tr key={env.id}>
                                                <td className={TD}>{[env.name, PROTOCOL_INFO[env.kind].label].filter(Boolean).join(', ')}</td>
                                                <td className={cn(TD, 'font-mono')}>{describeLink(env.link)}</td>
                                                <td className={cn(TD, 'text-right tabular-nums')}>
                                                    {project.devices.filter((d) => lines.get(d.id) === env.id).length}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}

                            <h2 className={H2}>{t('report.devices')}</h2>
                            <table className={TABLE}>
                                <thead>
                                    <tr>
                                        <th className={TH}>{t('report.col.device')}</th>
                                        <th className={TH}>{t('report.col.model')}</th>
                                        <th className={TH}>{t('report.col.address')}</th>
                                        <th className={TH}>{t('report.col.link')}</th>
                                        <th className={cn(TH, 'text-right')}>{t('report.col.configured')}</th>
                                        <th className={cn(TH, 'text-right')}>{t('report.col.problems')}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {report.map((d) => {
                                        const up = d.env ? isLineUp(connections[d.env.id]) : false
                                        const state = states[d.device.id]
                                        const link = !d.env
                                            ? t('report.link.detached')
                                            : !up
                                              ? t('report.link.off')
                                              : state?.link === 'online'
                                                ? state.fault
                                                    ? t('device.state.fault')
                                                    : t('report.link.online')
                                                : t('report.link.offline')
                                        const problems = d.rows.filter((r) => r.status === 'unwritten' || r.status === 'differs').length
                                        return (
                                            <tr key={d.device.id}>
                                                <td className={cn(TD, 'font-medium')}>{d.device.name}</td>
                                                <td className={TD}>{d.profile ? `${d.profile.vendor} ${d.profile.model}` : '—'}</td>
                                                <td className={cn(TD, 'whitespace-nowrap font-mono')}>{d.address}</td>
                                                <td className={cn(TD, 'whitespace-nowrap')}>{link}</td>
                                                <td className={cn(TD, 'text-right tabular-nums')}>{d.rows.length}</td>
                                                <td className={cn(TD, 'text-right tabular-nums', problems > 0 && 'font-semibold text-amber-700')}>
                                                    {problems || '—'}
                                                </td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>

                            {report
                                .filter((d) => d.rows.length > 0)
                                .map((d) => (
                                    <section key={d.device.id} className="break-inside-avoid-page">
                                        <h3 className="mb-1 mt-5 text-[13px] font-semibold">
                                            {d.device.name}
                                            <span className="font-normal text-neutral-600">
                                                {' — '}
                                                {d.profile ? `${d.profile.vendor} ${d.profile.model}` : ''}, {t('report.address', { address: d.address })}
                                            </span>
                                        </h3>
                                        <table className={TABLE}>
                                            <thead>
                                                <tr>
                                                    <th className={TH}>{t('report.col.parameter')}</th>
                                                    <th className={cn(TH, 'text-right')}>{t('report.col.value')}</th>
                                                    <th className={cn(TH, 'text-right')}>{t('report.col.onDevice')}</th>
                                                    <th className={TH}>{t('report.col.state')}</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {d.rows.map((r) => (
                                                    <tr key={r.key}>
                                                        <td className={TD}>{r.name}</td>
                                                        <td className={cn(TD, 'whitespace-nowrap text-right font-mono')}>
                                                            {r.value}
                                                            {r.unit && <span className="text-neutral-500"> {r.unit}</span>}
                                                        </td>
                                                        <td className={cn(TD, 'whitespace-nowrap text-right font-mono')}>{r.device ?? '—'}</td>
                                                        <td className={cn(TD, 'whitespace-nowrap', STATUS_CLASS[r.status])}>
                                                            {t(`report.status.${r.status}`)}
                                                            {r.writtenAt && <span className="text-neutral-500"> {time(r.writtenAt)}</span>}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </section>
                                ))}

                            <h2 className={H2}>{t('report.journal')}</h2>
                            {journalShown.length === 0 ? (
                                <p className="text-neutral-500">{t('report.journalEmpty')}</p>
                            ) : (
                                <>
                                    {(journal?.length ?? 0) > JOURNAL_SHOWN && (
                                        <p className="mb-1 text-neutral-500">{t('report.journalTail', { count: JOURNAL_SHOWN })}</p>
                                    )}
                                    <table className={TABLE}>
                                        <thead>
                                            <tr>
                                                <th className={TH}>{t('report.col.time')}</th>
                                                <th className={TH}>{t('report.col.device')}</th>
                                                <th className={TH}>{t('report.col.parameter')}</th>
                                                <th className={cn(TH, 'text-right')}>{t('report.col.before')}</th>
                                                <th className={cn(TH, 'text-right')}>{t('report.col.after')}</th>
                                                <th className={TH}>{t('report.col.result')}</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {journalShown.map((e, i) => {
                                                const s = useProjectStore.getState()
                                                const p = getDeviceParameter(s, e.deviceId, e.key)
                                                const show = (v: WriteJournalEntry['value'] | undefined) =>
                                                    v === undefined ? '—' : p ? formatValue(p, v, locale).text : String(v)
                                                return (
                                                    <tr key={i}>
                                                        <td className={cn(TD, 'whitespace-nowrap tabular-nums')}>{time(e.at)}</td>
                                                        <td className={TD}>{deviceName.get(e.deviceId) ?? e.device}</td>
                                                        <td className={TD}>{p ? localize(p.name, locale) : e.key}</td>
                                                        <td className={cn(TD, 'text-right font-mono')}>{show(e.before)}</td>
                                                        <td className={cn(TD, 'text-right font-mono')}>{show(e.value)}</td>
                                                        <td className={cn(TD, e.ok ? 'text-emerald-700' : 'text-red-700')}>
                                                            {e.ok ? t('report.ok') : e.error ? describeError(e.error, t) : t('report.failed')}
                                                        </td>
                                                    </tr>
                                                )
                                            })}
                                        </tbody>
                                    </table>
                                </>
                            )}

                            <footer className="mt-10 grid grid-cols-2 gap-x-10 gap-y-6 break-inside-avoid-page">
                                {(['report.sign.engineer', 'report.sign.customer'] as const).map((k) => (
                                    <div key={k}>
                                        <div className="text-neutral-600">{t(k)}</div>
                                        <div className="mt-6 border-b border-neutral-900" />
                                        <div className="mt-0.5 text-[10px] text-neutral-500">{t('report.sign.hint')}</div>
                                    </div>
                                ))}
                            </footer>
                        </article>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    )
}

const H2 = 'mb-1.5 mt-6 text-[14px] font-semibold'
const TABLE = 'w-full border-collapse text-left'
const TH = 'border-b border-neutral-400 px-1.5 py-1 align-bottom text-[11px] font-medium text-neutral-600'
const TD = 'border-b border-neutral-200 px-1.5 py-1 align-top'

/**
 * Печать листа: копия разметки во временном фрейме со стилями приложения — на бумагу идёт только акт,
 * без окна и затемнения; «Сохранить как PDF» — в диалоге печати системы.
 */
async function printSheet(sheet: HTMLElement, title: string): Promise<void> {
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
    document.body.appendChild(frame)
    const doc = frame.contentDocument!
    doc.open()
    doc.write('<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>')
    doc.close()
    doc.title = title
    const loads: Promise<unknown>[] = []
    for (const node of Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))) {
        const copy = node.cloneNode(true) as HTMLElement
        if (copy instanceof HTMLLinkElement) loads.push(new Promise((r) => ((copy.onload = r), (copy.onerror = r))))
        doc.head.appendChild(copy)
    }
    const page = doc.createElement('style')
    page.textContent = '@page { size: A4; margin: 12mm } body { margin: 0; background: #fff } article { box-shadow: none !important; max-width: none !important; padding: 0 !important }'
    doc.head.appendChild(page)
    doc.body.innerHTML = sheet.outerHTML
    // Стили подгружаются из кэша; если какой-то не ответит — печатаем через секунду как есть
    await Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, 1000))])
    const win = frame.contentWindow!
    win.addEventListener('afterprint', () => frame.remove())
    win.focus()
    win.print()
    // Если afterprint не придёт (часть браузеров), фрейм всё равно уходит
    setTimeout(() => frame.isConnected && frame.remove(), 60_000)
}
