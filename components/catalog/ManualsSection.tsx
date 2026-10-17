'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Download, ExternalLink, FileUp, Loader2, Pencil, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { compareSemver } from '@core/models'
import { catalogApi, type Manual, type ManualMetaInput } from '@lib/api'
import { confirmAction } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { useTranslation, type Translate } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Label } from '@components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'

const ANY = '__any__'
const MAX_MB = 200

export function formatSize(bytes: number, locale: string): string {
    const [kb, mb] = locale === 'ru' ? ['КБ', 'МБ'] : ['KB', 'MB']
    return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} ${mb}` : `${Math.max(1, Math.round(bytes / 1024))} ${kb}`
}

/** «для всех версий», «с v1.3.0», «до v1.2.0», «v1.0.0 — v1.2.0». */
export function describeRange(m: Pick<Manual, 'fromVersion' | 'toVersion'>, t: Translate): string {
    if (m.fromVersion && m.toVersion) {
        return m.fromVersion === m.toVersion
            ? t('manual.range.only', { version: m.fromVersion })
            : t('manual.range.between', { from: m.fromVersion, to: m.toVersion })
    }
    if (m.fromVersion) return t('manual.range.from', { version: m.fromVersion })
    if (m.toVersion) return t('manual.range.to', { version: m.toVersion })
    return t('manual.range.all')
}

interface Draft {
    file: File | null
    title: string
    from: string
    to: string
}

/** Руководства PDF модели: одно может подходить к нескольким версиям профиля, у разных версий — разные. */
export function ManualsSection({ code, versions }: { code: string; versions: string[] }) {
    const { t, locale } = useTranslation()
    const showError = useErrorToast()
    const [manuals, setManuals] = useState<Manual[] | null>(null)
    const [draft, setDraft] = useState<Draft | null>(null)
    const [editing, setEditing] = useState<string | null>(null)
    const [progress, setProgress] = useState<{ id: string; value: number } | null>(null)
    const addRef = useRef<HTMLInputElement>(null)
    const replaceRef = useRef<HTMLInputElement>(null)
    const replaceId = useRef<string | null>(null)

    const ascending = useMemo(() => [...versions].sort(compareSemver), [versions])

    const load = useCallback(() => {
        catalogApi
            .manuals(code)
            .then((r) => setManuals(r.manuals))
            .catch(showError)
    }, [code, showError])
    useEffect(() => {
        setManuals(null)
        setDraft(null)
        setEditing(null)
        load()
    }, [load])

    function tooBig(file: File): boolean {
        if (file.size <= MAX_MB * 1024 * 1024) return false
        toast.error(t('manual.tooBig', { max: MAX_MB }))
        return true
    }

    function pickNew(file: File | undefined) {
        if (!file || tooBig(file)) return
        setEditing(null)
        setDraft({ file, title: file.name.replace(/\.pdf$/i, ''), from: ANY, to: ANY })
    }

    async function upload() {
        if (!draft?.file) return
        setProgress({ id: 'new', value: 0 })
        try {
            await catalogApi.uploadManual(code, draft.file, metaOf(draft), (value) => setProgress({ id: 'new', value }))
            toast.success(t('manual.uploaded'))
            setDraft(null)
            load()
        } catch (e) {
            showError(e)
        } finally {
            setProgress(null)
        }
    }

    async function replace(file: File | undefined) {
        const id = replaceId.current
        if (!file || !id || tooBig(file)) return
        setProgress({ id, value: 0 })
        try {
            await catalogApi.replaceManual(code, id, file, (value) => setProgress({ id, value }))
            toast.success(t('manual.replaced'))
            load()
        } catch (e) {
            showError(e)
        } finally {
            setProgress(null)
        }
    }

    async function saveMeta(m: Manual) {
        if (!draft) return
        try {
            await catalogApi.updateManual(code, m.id, metaOf(draft))
            setEditing(null)
            setDraft(null)
            load()
        } catch (e) {
            showError(e)
        }
    }

    async function remove(m: Manual) {
        const ok = await confirmAction({
            title: t('manual.delete'),
            description: t('manual.deleteConfirm', { name: m.title || m.fileName }),
            confirmText: t('common.delete'),
            destructive: true,
        })
        if (!ok) return
        try {
            await catalogApi.deleteManual(code, m.id)
            load()
        } catch (e) {
            showError(e)
        }
    }

    function metaOf(d: Draft): ManualMetaInput {
        return { title: d.title.trim(), fromVersion: d.from === ANY ? null : d.from, toVersion: d.to === ANY ? null : d.to }
    }

    const rangeInvalid = draft !== null && draft.from !== ANY && draft.to !== ANY && compareSemver(draft.from, draft.to) > 0

    const form = (onSave: () => void, saveLabel: string) =>
        draft && (
            <div className="space-y-3 rounded-md border bg-muted/30 p-3">
                <div className="space-y-1.5">
                    <Label htmlFor="manual-title">{t('manual.title')}</Label>
                    <Input
                        id="manual-title"
                        value={draft.title}
                        maxLength={200}
                        onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                        className="h-8"
                    />
                </div>
                <div className="grid grid-cols-2 gap-2">
                    {(['from', 'to'] as const).map((edge) => (
                        <div key={edge} className="space-y-1.5">
                            <Label>{t(edge === 'from' ? 'manual.fromVersion' : 'manual.toVersion')}</Label>
                            <Select value={draft[edge]} onValueChange={(v) => setDraft({ ...draft, [edge]: v })}>
                                <SelectTrigger className="h-8">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={ANY}>{t('manual.anyVersion')}</SelectItem>
                                    {ascending.map((v) => (
                                        <SelectItem key={v} value={v}>
                                            v{v}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    ))}
                </div>
                {rangeInvalid && <p className="text-xs text-destructive">{t('manual.rangeInvalid')}</p>}
                {progress?.id === 'new' && <ProgressBar value={progress.value} />}
                <div className="flex justify-end gap-2">
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                            setDraft(null)
                            setEditing(null)
                        }}
                        disabled={progress !== null}
                    >
                        {t('common.cancel')}
                    </Button>
                    <Button size="sm" onClick={onSave} disabled={rangeInvalid || progress !== null}>
                        {progress?.id === 'new' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {saveLabel}
                    </Button>
                </div>
            </div>
        )

    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
                <Label>{t('manual.section')}</Label>
                <Button variant="outline" size="sm" onClick={() => addRef.current?.click()} disabled={progress !== null}>
                    <FileUp className="h-3.5 w-3.5" />
                    {t('manual.upload')}
                </Button>
            </div>
            <input
                ref={addRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                    pickNew(e.target.files?.[0])
                    e.target.value = ''
                }}
            />
            <input
                ref={replaceRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                    void replace(e.target.files?.[0])
                    e.target.value = ''
                }}
            />

            {draft?.file && !editing && form(() => void upload(), t('manual.uploadConfirm', { size: formatSize(draft.file!.size, locale) }))}

            {manuals === null ? (
                <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {t('app.loading')}
                </div>
            ) : manuals.length === 0 ? (
                <p className="rounded-md border border-dashed px-3 py-3 text-xs text-muted-foreground">{t('manual.none')}</p>
            ) : (
                <div className="divide-y rounded-md border">
                    {manuals.map((m) => (
                        <div key={m.id} className="px-3 py-2">
                            <div className="flex items-center gap-2">
                                <BookOpen className="h-4 w-4 shrink-0 text-muted-foreground" />
                                <div className="min-w-0 flex-1">
                                    <div className="truncate text-sm">{m.title || m.fileName}</div>
                                    <div className="truncate text-xs text-muted-foreground">
                                        {describeRange(m, t)} · {formatSize(m.size, locale)} ·{' '}
                                        {new Date(m.uploadedAt).toLocaleDateString(locale)}
                                    </div>
                                </div>
                                <IconLink href={catalogApi.manualUrl(code, m.id)} title={t('manual.open')} external>
                                    <ExternalLink className="h-3.5 w-3.5" />
                                </IconLink>
                                <IconLink href={catalogApi.manualUrl(code, m.id, true)} title={t('manual.download')}>
                                    <Download className="h-3.5 w-3.5" />
                                </IconLink>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7"
                                    title={t('manual.replace')}
                                    disabled={progress !== null}
                                    onClick={() => {
                                        replaceId.current = m.id
                                        replaceRef.current?.click()
                                    }}
                                >
                                    {progress?.id === m.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7"
                                    title={t('manual.edit')}
                                    onClick={() => {
                                        setEditing(m.id)
                                        setDraft({ file: null, title: m.title, from: m.fromVersion ?? ANY, to: m.toVersion ?? ANY })
                                    }}
                                >
                                    <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 text-destructive hover:text-destructive"
                                    title={t('manual.delete')}
                                    onClick={() => void remove(m)}
                                >
                                    <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                            </div>
                            {progress?.id === m.id && <ProgressBar value={progress.value} className="mt-2" />}
                            {editing === m.id && <div className="mt-2">{form(() => void saveMeta(m), t('common.apply'))}</div>}
                        </div>
                    ))}
                </div>
            )}
            <p className="text-xs text-muted-foreground">{t('manual.hint', { max: MAX_MB })}</p>
        </div>
    )
}

function ProgressBar({ value, className }: { value: number; className?: string }) {
    return (
        <div className={className}>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-primary transition-all" style={{ width: `${Math.round(value * 100)}%` }} />
            </div>
        </div>
    )
}

function IconLink({ href, title, external, children }: { href: string; title: string; external?: boolean; children: React.ReactNode }) {
    return (
        <a
            href={href}
            title={title}
            aria-label={title}
            {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : { download: '' })}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
            {children}
        </a>
    )
}
