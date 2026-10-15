'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Download, FolderOpen, Loader2, Plus, RefreshCw, Search, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { PROTOCOLS, PROTOCOL_COLORS, PROTOCOL_INFO, type EnvironmentKind } from '@core/models'
import type { ProjectSummary } from '@core/projects/ProjectLoader'
import { ProjectCover } from '@components/project/ProjectCover'
import { api, downloadFile, runtimeApi } from '@lib/api'
import { ask, confirmAction, countEdits, useProjectStore } from '@lib/stores'
import { useErrorToast, useNow } from '@lib/hooks'
import { formatAgo } from '@lib/i18n/time'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Card, CardContent } from '@components/ui/card'
import { Input } from '@components/ui/input'
import { NewProjectDialog } from '@components/project/NewProjectDialog'

interface ListResponse {
    projects: ProjectSummary[]
    openProjectId: string | null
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
    const [openProjectId, setOpenProjectId] = useState<string | null>(null)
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
            setOpenProjectId(data.openProjectId)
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
        return q ? projects.filter((p) => p.name.toLowerCase().includes(q)) : projects
    }, [projects, query])

    // ===========================================================================
    // ОТКРЫТИЕ (с вопросом о несохранённых изменениях открытого проекта)
    // ===========================================================================

    async function openProject(projectId: string) {
        const s = useProjectStore.getState()
        const unsaved = s.project && s.projectId !== projectId && (s.dirty || countEdits(s.edits) > 0)
        if (unsaved && s.project) {
            const choice = await ask({
                title: t('home.switch.title'),
                description: t('home.switch.text', { name: s.project.meta.name }),
                confirmText: t('home.switch.save'),
                secondaryText: t('common.dontSave'),
            })
            if (choice === 'cancel') return
            if (choice === 'confirm') {
                try {
                    await runtimeApi.save()
                    useProjectStore.getState().setSaved(s.fileName ?? '')
                } catch (e) {
                    showError(e)
                    return
                }
            }
        }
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

            {projects.length > 6 && (
                <div className="relative mb-4 max-w-sm">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('home.search')} className="pl-9" />
                </div>
            )}

            {loading && projects.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t('app.loading')}
                </div>
            ) : projects.length === 0 ? (
                <Card>
                    <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
                        <FolderOpen className="h-10 w-10 text-muted-foreground/50" />
                        <div className="font-medium">{t('home.empty.title')}</div>
                        <p className="max-w-md text-sm text-muted-foreground">{t('home.empty.text')}</p>
                        <Button className="mt-2" onClick={() => setNewOpen(true)}>
                            <Plus className="h-4 w-4" />
                            {t('home.new')}
                        </Button>
                    </CardContent>
                </Card>
            ) : filtered.length === 0 ? (
                <div className="py-16 text-center text-sm text-muted-foreground">{t('home.noMatches')}</div>
            ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {filtered.map((p) => {
                        const isOpen = p.projectId !== null && p.projectId === openProjectId
                        const modified = formatAgo(p.modifiedAt, now, t, tp, locale)
                        return (
                            <Card key={p.fileName} className={cn('flex flex-col overflow-hidden', !p.supported && 'opacity-80')}>
                                <ProjectCover
                                    projectId={p.projectId}
                                    imageUrl={p.imageUrl}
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
                                        {isOpen && (
                                            <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                                {t('home.isOpen')}
                                            </span>
                                        )}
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
                                            onClick={() => p.projectId && void openProject(p.projectId)}
                                        >
                                            <FolderOpen className="h-4 w-4" />
                                            {t('home.open')}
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