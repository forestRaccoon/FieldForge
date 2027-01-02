'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, AppWindow, Download, FolderOpen, Loader2, Plus, RefreshCw, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { PROTOCOLS, PROTOCOL_COLORS, PROTOCOL_INFO, type EnvironmentKind } from '@core/models'
import type { ProjectSummary } from '@core/projects/ProjectLoader'
import type { OpenProjectSummary } from '@core/runtime/types'
import { ProjectCover } from '@components/project/ProjectCover'
import { api, downloadFile } from '@lib/api'
import { confirmAction, useOpenProjects, useProjectStore } from '@lib/stores'
import { useErrorToast, useNow } from '@lib/hooks'
import { formatAgo } from '@lib/i18n/time'
import { cn, openProjectWindow } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Card, CardContent } from '@components/ui/card'
import { SearchInput } from '@components/ui/search-input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { NewProjectDialog } from '@components/project/NewProjectDialog'

interface ListResponse {
    projects: ProjectSummary[]
}

const SORTS = ['modified', 'name', 'devices'] as const
type SortKey = (typeof SORTS)[number]

const byName = (a: ProjectSummary, b: ProjectSummary) => a.name.localeCompare(b.name)
const SORTERS: Record<SortKey, (a: ProjectSummary, b: ProjectSummary) => number> = {
    modified: (a, b) => (b.modifiedAt ?? '').localeCompare(a.modifiedAt ?? '') || byName(a, b),
    name: byName,
    devices: (a, b) => b.deviceCount - a.deviceCount || byName(a, b),
}

interface ImportPreview {
    projectId: string
    name: string
    deviceCount: number
    projectStatus: 'new' | 'exists' | 'name-taken'
    profiles: Array<{ key: string; status: 'new' | 'same' | 'different' | 'conflict'; message: string | null }>
    canApply: boolean
}

function isKind(value: string): value is EnvironmentKind {
    return (PROTOCOLS as readonly string[]).includes(value)
}

export default function ProjectsPage() {
    const { t, tp, locale } = useTranslation()
    const router = useRouter()
    const showError = useErrorToast()
    const now = useNow(30_000)

    const [projects, setProjects] = useState<ProjectSummary[]>([])
    const open = useOpenProjects((s) => s.open)
    const openById = useMemo(() => new Map(open.map((p) => [p.projectId, p])), [open])
    const [sort, setSort] = useState<SortKey>('modified')
    const [loading, setLoading] = useState(true)
    const [importing, setImporting] = useState(false)
    const [query, setQuery] = useState('')
    const [newOpen, setNewOpen] = useState(false)
    const fileRef = useRef<HTMLInputElement>(null)

    const load = useCallback(async () => {
        setLoading(true)
        try {
            const data = await api.get<ListResponse>('/api/projects')
            setProjects(data.projects)
        } catch (e) {
            showError(e)
        } finally {
            setLoading(false)
        }
    }, [showError])

    useEffect(() => {
        void load()
    }, [load])

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase()
        const list = q ? projects.filter((p) => p.name.toLowerCase().includes(q)) : projects
        return [...list].sort(SORTERS[sort])
    }, [projects, query, sort])

    // Другой проект не закрывается: остаётся открытым (в рельсе), его незаписанные правки — в памяти окна
    function openProject(projectId: string) {
        router.push(`/projects/${encodeURIComponent(projectId)}`)
    }

    // ===========================================================================
    // УДАЛЕНИЕ И ЭКСПОРТ
    // ===========================================================================

    async function deleteProject(p: ProjectSummary) {
        if (!p.projectId) return
        const ok = await confirmAction({
            title: t('common.delete'),
            description: t('home.deleteConfirm', { name: p.name }),
            confirmText: t('common.delete'),
            destructive: true,
        })
        if (!ok) return
        try {
            await api.delete(`/api/projects/${encodeURIComponent(p.projectId)}`)
            if (useProjectStore.getState().projectId === p.projectId) useProjectStore.getState().reset()
            toast.success(t('home.deleted', { name: p.name }))
            void load()
        } catch (e) {
            showError(e)
        }
    }

    async function exportProject(p: ProjectSummary) {
        if (!p.projectId) return
        try {
            await downloadFile(`/api/projects/${encodeURIComponent(p.projectId)}/export`, `${p.fileName}.field-forge.json`)
        } catch (e) {
            showError(e)
        }
    }

    // ===========================================================================
    // ИМПОРТ ПАКЕТА: просмотр → подтверждение → запись
    // ===========================================================================

    async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        if (fileRef.current) fileRef.current.value = ''
        if (!file) return

        let pkg: unknown
        try {
            pkg = JSON.parse(await file.text())
        } catch {
            toast.error(t('import.invalidJson'))
            return
        }

        setImporting(true)
        try {
            const preview = await api.post<ImportPreview>('/api/projects/import', { package: pkg, mode: 'preview' })

            if (!preview.canApply) {
                const conflict = preview.profiles.find((p) => p.status === 'conflict')
                toast.error(t('import.blocked'), {
                    description:
                        preview.projectStatus === 'name-taken'
                            ? t('import.blocked.nameTaken', { name: preview.name })
                            : conflict?.message ?? undefined,
                })
                return
            }

            const count = (s: string) => preview.profiles.filter((p) => p.status === s).length
            const different = preview.profiles.filter((p) => p.status === 'different').map((p) => p.key)
            const lines = [
                t('import.preview.devices', { count: preview.deviceCount }),
                preview.projectStatus === 'exists' ? t('import.preview.projectExists') : t('import.preview.projectNew'),
                count('new') > 0 ? t('import.preview.profilesNew', { count: count('new') }) : null,
                count('same') > 0 ? t('import.preview.profilesSame', { count: count('same') }) : null,
                different.length > 0 ? t('import.preview.profilesDifferent', { list: different.join(', ') }) : null,
            ].filter(Boolean)

            const ok = await confirmAction({
                title: t('import.preview.title', { name: preview.name }),
                description: lines.join('\n'),
                confirmText: t('import.preview.confirm'),
                destructive: preview.projectStatus === 'exists' || different.length > 0,
            })
            if (!ok) return

            const result = await api.post<{ projectId: string }>('/api/projects/import', {
                package: pkg,
                mode: 'apply',
                overwriteProject: preview.projectStatus === 'exists',
                overwriteProfiles: different.length > 0,
            })
            toast.success(t('import.done', { name: preview.name }))
            router.push(`/projects/${encodeURIComponent(result.projectId)}`)
        } catch (err) {
            showError(err)
        } finally {
            setImporting(false)
        }
    }

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    return (
        <div className="container mx-auto max-w-6xl py-8">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-semibold">{t('projects.title')}</h1>
                    <p className="text-sm text-muted-foreground">{t('home.subtitle')}</p>
                </div>
                <div className="flex gap-2">
                    <Button variant="outline" size="icon" onClick={() => void load()} disabled={loading} title={t('common.refresh')}>
                        <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
                    </Button>
                    <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={importing} title={t('home.importHint')}>
                        {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                        {t('home.import')}
                    </Button>
                    <Button onClick={() => setNewOpen(true)}>
                        <Plus className="h-4 w-4" />
                        {t('home.new')}
                    </Button>
                </div>
            </div>

            <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={handleImport} />

            {projects.length > 1 && (
                <div className="mb-4 flex flex-wrap items-center gap-2">
                    <SearchInput value={query} onChange={setQuery} placeholder={t('home.search')} className="w-72" />
                    <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
                        <SelectTrigger className="w-48" aria-label={t('home.sort')}>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {SORTS.map((key) => (
                                <SelectItem key={key} value={key}>
                                    {t(`home.sort.${key}`)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            )}

            {loading && projects.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t('app.loading')}
                </div>
            ) : projects.length === 0 ? (
                <Card>
                    <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
                        <FolderOpen className="h-10 w-10 text-muted-foreground/50" />
                        <div className="font-medium">{t('home.empty.title')}</div>
                        <p className="max-w-md text-sm text-muted-foreground">{t('home.empty.text')}</p>
                        {/* Как идёт работа — по шагам: это и есть порядок наладки */}
                        <ol className="mt-3 grid w-full max-w-3xl gap-3 text-left sm:grid-cols-3">
                            {(['scheme', 'offline', 'write'] as const).map((step, i) => (
                                <li key={step} className="flex gap-3 rounded-md border bg-muted/30 p-3">
                                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold tabular-nums text-primary">
                                        {i + 1}
                                    </span>
                                    <span className="min-w-0">
                                        <span className="block text-sm font-medium">{t(`home.step.${step}`)}</span>
                                        <span className="block text-xs text-muted-foreground">{t(`home.step.${step}.text`)}</span>
                                    </span>
                                </li>
                            ))}
                        </ol>
                        <div className="mt-3 flex gap-2">
                            <Button onClick={() => setNewOpen(true)}>
                                <Plus className="h-4 w-4" />
                                {t('home.new')}
                            </Button>
                            <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={importing} title={t('home.importHint')}>
                                {t('home.import')}
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            ) : filtered.length === 0 ? (
                <div className="py-16 text-center text-sm text-muted-foreground">{t('home.noMatches')}</div>
            ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {filtered.map((p) => {
                        const live = p.projectId ? openById.get(p.projectId) : undefined
                        const modified = formatAgo(p.modifiedAt, now, t, tp, locale)
                        return (
                            <Card key={p.fileName} className={cn('flex flex-col overflow-hidden', !p.supported && 'opacity-80')}>
                                <ProjectCover
                                    projectId={p.projectId}
                                    imageUrl={p.imageUrl}
                                    sketch={p.sketch}
                                    className="border-b"
                                    onChange={
                                        p.supported && p.projectId
                                            ? (imageUrl) =>
                                                setProjects((list) =>
                                                    list.map((x) => (x.fileName === p.fileName ? { ...x, imageUrl } : x))
                                                )
                                            : undefined
                                    }
                                />
                                <CardContent className="flex flex-1 flex-col gap-3 p-4">
                                    <div className="flex items-start gap-2">
                                        <div className="min-w-0 flex-1">
                                            <div className="truncate font-medium" title={p.name}>
                                                {p.name}
                                            </div>
                                            {modified && (
                                                <div className="text-xs text-muted-foreground">{t('home.modified', { time: modified })}</div>
                                            )}
                                        </div>
                                        {live && <OpenBadge summary={live} />}
                                    </div>

                                    {p.supported ? (
                                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                            {p.protocols.filter(isKind).map((kind) => (
                                                <span
                                                    key={kind}
                                                    className="flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-medium"
                                                >
                                                    <span
                                                        className="h-2 w-2 rounded-full"
                                                        style={{ background: PROTOCOL_COLORS[kind] }}
                                                    />
                                                    {PROTOCOL_INFO[kind].label}
                                                </span>
                                            ))}
                                            <span>{tp('count.devices', p.deviceCount)}</span>
                                        </div>
                                    ) : (
                                        <div className="flex items-start gap-2 rounded-md border border-status-warning/40 bg-status-warning/10 p-2 text-xs">
                                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-status-warning" />
                                            <div>
                                                <div className="font-medium">{t('home.unsupported')}</div>
                                                <div className="text-muted-foreground">{p.problem}</div>
                                                {!p.projectId && (
                                                    <div className="text-muted-foreground">{t('home.unreadableHint', { file: p.fileName })}</div>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    <div className="mt-auto flex gap-2">
                                        <Button
                                            size="sm"
                                            className="flex-1"
                                            disabled={!p.supported || !p.projectId}
                                            onClick={() => p.projectId && openProject(p.projectId)}
                                        >
                                            <FolderOpen className="h-4 w-4" />
                                            {t('home.open')}
                                        </Button>
                                        <Button
                                            size="icon"
                                            variant="ghost"
                                            className="h-8 w-8"
                                            disabled={!p.supported || !p.projectId}
                                            onClick={() => p.projectId && openProjectWindow(p.projectId)}
                                            title={t('shell.project.newWindow')}
                                            aria-label={t('shell.project.newWindow')}
                                        >
                                            <AppWindow className="h-4 w-4" />
                                        </Button>
                                        <Button
                                            size="icon"
                                            variant="ghost"
                                            className="h-8 w-8"
                                            disabled={!p.supported || !p.projectId}
                                            onClick={() => void exportProject(p)}
                                            title={t('home.export')}
                                        >
                                            <Download className="h-4 w-4" />
                                        </Button>
                                        <Button
                                            size="icon"
                                            variant="ghost"
                                            className="h-8 w-8 text-destructive hover:text-destructive"
                                            disabled={!p.projectId}
                                            onClick={() => void deleteProject(p)}
                                            title={t('common.delete')}
                                        >
                                            <Trash2 className="h-4 w-4" />
                                        </Button>
                                    </div>
                                </CardContent>
                            </Card>
                        )
                    })}
                </div>
            )}

            <NewProjectDialog
                open={newOpen}
                onOpenChange={setNewOpen}
                onCreated={(projectId) => {
                    setNewOpen(false)
                    router.push(`/projects/${encodeURIComponent(projectId)}`)
                }}
            />
        </div>
    )
}

/** Проект открыт (в этом или другом окне): на связи ли его линии и устройства. */
function OpenBadge({ summary }: { summary: OpenProjectSummary }) {
    const { t } = useTranslation()
    const background = summary.windows === 0
    const detail = summary.simulation
        ? t('simulation.name').toLowerCase()
        : background
          ? t('shell.project.background')
          : summary.devices.total > 0
            ? t('shell.project.devices', { online: summary.devices.online, total: summary.devices.total })
            : t('shell.project.lines', { connected: summary.lines.connected, total: summary.lines.total })
    return (
        <span
            className={cn(
                'flex shrink-0 items-center gap-1.5 rounded px-1.5 py-0.5 text-2xs font-medium',
                background ? 'bg-muted text-muted-foreground' : 'bg-primary/15 text-primary'
            )}
            title={detail}
        >
            {summary.dirty && <span className="h-1.5 w-1.5 rounded-full bg-status-warning" />}
            {t('home.isOpen')}
            <span className="font-normal opacity-80">{detail}</span>
        </span>
    )
}
