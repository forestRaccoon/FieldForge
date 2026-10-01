'use client'

import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { catalogApi, type ArchiveKind, type ArchiveSummary } from '@lib/api'
import { describeError } from '@lib/i18n/errors'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'

const STATUS_STYLE: Record<ArchiveSummary['items'][number]['status'], string> = {
    new: 'bg-status-online/15 text-status-online',
    same: 'bg-muted text-muted-foreground',
    different: 'bg-status-warning/15 text-status-warning',
    exists: 'bg-status-warning/15 text-status-warning',
    conflict: 'bg-destructive/15 text-destructive',
    invalid: 'bg-destructive/15 text-destructive',
}

interface ArchiveImportDialogProps {
    kind: ArchiveKind
    file: File | null
    open: boolean
    onOpenChange: (open: boolean) => void
    onDone?: () => void
}

/** Просмотр архива → подтверждение → запись. Архив с ошибками целиком не импортируется. */
export function ArchiveImportDialog({ kind, file, open, onOpenChange, onDone }: ArchiveImportDialogProps) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const [summary, setSummary] = useState<ArchiveSummary | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [loading, setLoading] = useState(false)
    const [applying, setApplying] = useState(false)
    const [showAll, setShowAll] = useState(false)

    useEffect(() => {
        if (!open || !file) return
        let cancelled = false
        setSummary(null)
        setError(null)
        setShowAll(false)
        setLoading(true)
        catalogApi
            .previewArchive(kind, file)
            .then((s) => !cancelled && setSummary(s))
            .catch((e) => !cancelled && setError(describeError(e, t)))
            .finally(() => !cancelled && setLoading(false))
        return () => {
            cancelled = true
        }
    }, [open, file, kind, t])

    const items = useMemo(
        () => (summary ? (showAll ? summary.items : summary.items.filter((i) => i.status !== 'same')) : []),
        [summary, showAll]
    )

    const overwrite = summary ? summary.counts.different + summary.counts.exists : 0
    const blocked = summary ? summary.counts.invalid + summary.counts.conflict > 0 : false

    async function apply() {
        if (!file || !summary) return
        setApplying(true)
        try {
            const result = await catalogApi.applyArchive(kind, file, overwrite > 0)
            toast.success(t('archive.done', { added: result.added, overwritten: result.overwritten }))
            onDone?.()
            onOpenChange(false)
        } catch (e) {
            showError(e)
        } finally {
            setApplying(false)
        }
    }

    return (
        <Dialog open={open} onOpenChange={(v) => !applying && onOpenChange(v)}>
            <DialogContent className="flex max-h-[85vh] flex-col overflow-hidden sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>{t(kind === 'profiles' ? 'archive.title.profiles' : 'archive.title.projects')}</DialogTitle>
                    {file && <div className="truncate font-mono text-xs text-muted-foreground">{file.name}</div>}
                </DialogHeader>

                {loading && (
                    <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {t('archive.analyzing')}
                    </div>
                )}

                {error && (
                    <div className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
                        <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
                        {error}
                    </div>
                )}

                {summary && (
                    <div className="flex min-h-0 flex-1 flex-col gap-3">
                        <div className="text-sm">
                            {t('archive.summary', { new: summary.counts.new, same: summary.counts.same, overwrite })}
                        </div>

                        {blocked ? (
                            <div className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
                                <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
                                {t('archive.blocked')}
                            </div>
                        ) : !summary.canApply ? (
                            <div className="flex gap-2 rounded-md border bg-muted/50 p-3 text-sm">
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-status-online" />
                                {t('archive.nothing')}
                            </div>
                        ) : null}

                        {items.length > 0 && (
                            <div className="min-h-0 flex-1 divide-y overflow-y-auto rounded-md border">
                                {items.map((item) => (
                                    <div key={item.path} className="px-3 py-2 text-sm">
                                        <div className="flex items-center gap-2">
                                            <span className="shrink-0 text-xs text-muted-foreground">{t(`archive.kind.${item.kind}`)}</span>
                                            <span className="min-w-0 flex-1 truncate" title={item.path}>
                                                {item.name ?? item.key ?? item.path}
                                            </span>
                                            <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium', STATUS_STYLE[item.status])}>
                                                {t(`archive.status.${item.status}`)}
                                            </span>
                                        </div>
                                        <div className="truncate font-mono text-[11px] text-muted-foreground">{item.path}</div>
                                        {item.message && <div className="text-xs text-destructive">{item.message}</div>}
                                        {item.status === 'invalid' &&
                                            item.issues.slice(0, 3).map((issue, i) => (
                                                <div key={i} className="font-mono text-[11px] text-muted-foreground">
                                                    {issue.path}: {issue.message}
                                                </div>
                                            ))}
                                    </div>
                                ))}
                            </div>
                        )}

                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                            <span>{summary.skipped.length > 0 && t('archive.skipped', { count: summary.skipped.length })}</span>
                            {summary.counts.same > 0 && (
                                <button type="button" className="text-primary hover:underline" onClick={() => setShowAll((s) => !s)}>
                                    {showAll ? t('archive.onlyChanges') : t('archive.showAll')}
                                </button>
                            )}
                        </div>
                    </div>
                )}

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={applying}>
                        {t('common.cancel')}
                    </Button>
                    <Button
                        variant={overwrite > 0 ? 'destructive' : 'default'}
                        onClick={() => void apply()}
                        disabled={!summary?.canApply || applying}
                    >
                        {applying && <Loader2 className="h-4 w-4 animate-spin" />}
                        {overwrite > 0 ? t('archive.importOverwrite') : t('archive.import')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}