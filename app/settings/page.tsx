'use client'

import { useRef, useState } from 'react'
import {
    Download,
    Upload,
    Loader2,
    Database,
    FolderKanban,
    Library,
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@lib/api'
import { useTranslation } from '@/messages'
import { useErrorMessage } from '@lib/hooks'
import { useLocaleStore, type Locale } from '@lib/stores'
import { Button } from '@components/ui/button'
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    CardDescription,
} from '@components/ui/card'
import { AppShell } from '@components/layout/AppShell'

// =============================================================================
// ТИПЫ
// =============================================================================

interface ImportResult {
    added: number
    overwritten: number
    skipped: number
}

// =============================================================================
// СТРАНИЦА
// =============================================================================

export default function SettingsPage() {
    const { t } = useTranslation()
    const translateError = useErrorMessage()
    const locale = useLocaleStore((s) => s.locale)
    const setLocale = useLocaleStore((s) => s.setLocale)

    const profilesInputRef = useRef<HTMLInputElement>(null)
    const projectsInputRef = useRef<HTMLInputElement>(null)

    const [importingProfiles, setImportingProfiles] = useState(false)
    const [importingProjects, setImportingProjects] = useState(false)

    const languages: Array<{ value: Locale; label: string }> = [
        { value: 'ru', label: 'Русский' },
        { value: 'en', label: 'English' },
    ]

    // ===========================================================================
    // ЭКСПОРТ
    // ===========================================================================

    function handleExportProfiles() {
        window.location.href = '/api/system/export/profiles'
    }

    function handleExportProjects() {
        window.location.href = '/api/system/export/projects'
    }

    // ===========================================================================
    // ИМПОРТ
    // ===========================================================================

    async function handleImportProfiles(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        if (!file) return

        setImportingProfiles(true)
        try {
            const formData = new FormData()
            formData.append('file', file)

            const result = await api.post<ImportResult>(
                '/api/system/import/profiles',
                formData,
                { multipart: true }
            )

            toast.success(
                t('settings.importProfilesResult', {
                    added: result.added,
                    overwritten: result.overwritten,
                })
            )
        } catch (e) {
            toast.error(translateError(e))
        } finally {
            setImportingProfiles(false)
            if (profilesInputRef.current) profilesInputRef.current.value = ''
        }
    }

    async function handleImportProjects(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        if (!file) return

        setImportingProjects(true)
        try {
            const formData = new FormData()
            formData.append('file', file)

            const result = await api.post<ImportResult>(
                '/api/system/import/projects',
                formData,
                { multipart: true }
            )

            toast.success(
                t('settings.importProjectsResult', {
                    added: result.added,
                    overwritten: result.overwritten,
                })
            )
        } catch (e) {
            toast.error(translateError(e))
        } finally {
            setImportingProjects(false)
            if (projectsInputRef.current) projectsInputRef.current.value = ''
        }
    }

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    return (
        <AppShell>
            <div className="container mx-auto py-8 max-w-2xl space-y-4">
                <h1 className="text-2xl font-semibold mb-6">{t('settings.title')}</h1>

                {/* Язык */}
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">{t('settings.language')}</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="flex gap-2">
                            {languages.map((lang) => (
                                <Button
                                    key={lang.value}
                                    variant={locale === lang.value ? 'default' : 'outline'}
                                    onClick={() => setLocale(lang.value)}
                                >
                                    {lang.label}
                                </Button>
                            ))}
                        </div>
                    </CardContent>
                </Card>

                {/* Профили */}
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base flex items-center gap-2">
                            <Library className="h-4 w-4" />
                            {t('settings.profiles')}
                        </CardTitle>
                        <CardDescription>
                            {t('settings.profilesHint')}
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="flex flex-wrap gap-2">
                            <Button variant="outline" onClick={handleExportProfiles}>
                                <Download className="h-4 w-4" />
                                {t('settings.exportProfiles')}
                            </Button>
                            <Button
                                variant="outline"
                                onClick={() => profilesInputRef.current?.click()}
                                disabled={importingProfiles}
                            >
                                {importingProfiles ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                    <Upload className="h-4 w-4" />
                                )}
                                {t('settings.importProfiles')}
                            </Button>
                        </div>
                        <input
                            ref={profilesInputRef}
                            type="file"
                            accept=".zip,application/zip"
                            onChange={handleImportProfiles}
                            className="hidden"
                        />
                    </CardContent>
                </Card>

                {/* Проекты */}
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base flex items-center gap-2">
                            <FolderKanban className="h-4 w-4" />
                            {t('settings.projects')}
                        </CardTitle>
                        <CardDescription>
                            {t('settings.projectsHint')}
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="flex flex-wrap gap-2">
                            <Button variant="outline" onClick={handleExportProjects}>
                                <Download className="h-4 w-4" />
                                {t('settings.exportProjects')}
                            </Button>
                            <Button
                                variant="outline"
                                onClick={() => projectsInputRef.current?.click()}
                                disabled={importingProjects}
                            >
                                {importingProjects ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                    <Upload className="h-4 w-4" />
                                )}
                                {t('settings.importProjects')}
                            </Button>
                        </div>
                        <input
                            ref={projectsInputRef}
                            type="file"
                            accept=".zip,application/zip"
                            onChange={handleImportProjects}
                            className="hidden"
                        />
                    </CardContent>
                </Card>

                {/* О программе */}
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">{t('settings.about')}</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2 text-sm text-muted-foreground">
                        <p>
                            <span className="font-medium text-foreground">{t('app.name')}</span>{' '}
                            — {t('settings.description')}
                        </p>
                        <p>{t('settings.version', { version: '0.1.0' })}</p>
                    </CardContent>
                </Card>
            </div>
        </AppShell>
    )
}