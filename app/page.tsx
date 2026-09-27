'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, FolderOpen, Trash2, RefreshCw, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { api, ApiClientError } from '@lib/api'
import { useTranslation } from '@/messages'
import { useErrorMessage } from '@lib/hooks'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { AppShell } from '@components/layout/AppShell'
import { NewProjectDialog } from '@components/project/NewProjectDialog'

// =============================================================================
// ТИПЫ
// =============================================================================

interface ProjectListItem {
    fileName: string
}

interface ProjectListResponse {
    projects: ProjectListItem[]
    errors: unknown[]
}

interface ImportResult {
    projectFileName: string
    projectOverwritten: boolean
    importedProfiles: string[]
    skippedProfiles: string[]
}

// =============================================================================
// СТРАНИЦА
// =============================================================================

export default function ProjectsPage() {
    const { t } = useTranslation()
    const translateError = useErrorMessage()
    const router = useRouter()

    const [projects, setProjects] = useState<ProjectListItem[]>([])
    const [loading, setLoading] = useState(true)
    const [importing, setImporting] = useState(false)
    const [newDialogOpen, setNewDialogOpen] = useState(false)

    const fileInputRef = useRef<HTMLInputElement>(null)

    // ===========================================================================
    // ЗАГРУЗКА
    // ===========================================================================

    async function loadProjects() {
        setLoading(true)
        try {
            const data = await api.get<ProjectListResponse>('/api/projects')
            setProjects(data.projects)
        } catch (e) {
            toast.error(translateError(e))
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        void loadProjects()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // ===========================================================================
    // ДЕЙСТВИЯ
    // ===========================================================================

    function openProject(fileName: string) {
        router.push(`/projects/${encodeURIComponent(fileName)}`)
    }

    async function deleteProject(fileName: string) {
        const confirmed = window.confirm(
            t('projects.delete.confirm', { name: fileName })
        )
        if (!confirmed) return

        try {
            await api.delete(`/api/projects/${encodeURIComponent(fileName)}`)
            toast.success(t('project.deleted', { name: fileName }))
            void loadProjects()
        } catch (e) {
            toast.error(translateError(e))
        }
    }

    // ===========================================================================
    // ИМПОРТ ПАКЕТА
    // ===========================================================================

    async function handleImportPackage(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        if (!file) return

        setImporting(true)
        try {
            const text = await file.text()
            const packageData = JSON.parse(text)

            const result = await api.post<ImportResult>(
                '/api/projects/import',
                packageData
            )

            toast.success(
                t('project.imported', {
                    name: result.projectFileName,
                    count: result.importedProfiles.length,
                })
            )

            void loadProjects()
            openProject(result.projectFileName)
        } catch (e) {
            toast.error(translateError(e))
        } finally {
            setImporting(false)
            if (fileInputRef.current) fileInputRef.current.value = ''
        }
    }

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    return (
        <AppShell>
            <div className="container mx-auto py-8">
                <div className="mb-6 flex items-center justify-between">
                    <h1 className="text-2xl font-semibold">{t('projects.title')}</h1>

                    <div className="flex gap-2">
                        <Button
                            variant="outline"
                            size="icon"
                            onClick={() => void loadProjects()}
                            disabled={loading}
                            title={t('common.refresh')}
                        >
                            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                        </Button>

                        <Button
                            variant="outline"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={importing}
                        >
                            <Upload className="h-4 w-4" />
                            {t('projects.import')}
                        </Button>

                        <Button onClick={() => setNewDialogOpen(true)}>
                            <Plus className="h-4 w-4" />
                            {t('projects.new')}
                        </Button>
                    </div>
                </div>

                <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleImportPackage}
                    className="hidden"
                />

                {loading && projects.length === 0 ? (
                    <div className="text-center py-16 text-muted-foreground">
                        {t('app.loading')}
                    </div>
                ) : projects.length === 0 ? (
                    <Card>
                        <CardContent className="py-16 text-center">
                            <p className="text-muted-foreground">{t('projects.empty')}</p>
                        </CardContent>
                    </Card>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {projects.map((project) => (
                            <Card key={project.fileName}>
                                <CardHeader>
                                    <CardTitle className="text-base truncate">
                                        {project.fileName}
                                    </CardTitle>
                                </CardHeader>
                                <CardContent className="flex gap-2">
                                    <Button
                                        variant="default"
                                        size="sm"
                                        className="flex-1"
                                        onClick={() => openProject(project.fileName)}
                                    >
                                        <FolderOpen className="h-4 w-4" />
                                        {t('projects.open')}
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => void deleteProject(project.fileName)}
                                        title={t('common.delete')}
                                    >
                                        <Trash2 className="h-4 w-4 text-destructive" />
                                    </Button>
                                </CardContent>
                            </Card>
                        ))}
                    </div>
                )}
            </div>

            <NewProjectDialog
                open={newDialogOpen}
                onOpenChange={setNewDialogOpen}
                onCreated={(fileName) => {
                    setNewDialogOpen(false)
                    void loadProjects()
                    openProject(fileName)
                }}
            />
        </AppShell>
    )
}