'use client'

import { useRef, useState } from 'react'
import { Download, FolderKanban, Info, Languages, Library, Upload } from 'lucide-react'
import { LOCALES, type Locale } from '@core/models'
import { downloadFile, type ArchiveKind } from '@lib/api'
import { useLocaleStore } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { ArchiveImportDialog } from '@components/settings/ArchiveImportDialog'
import pkg from '@/package.json'

const LANGUAGE_NAMES: Record<Locale, string> = { ru: 'Русский', en: 'English' }

export default function SettingsPage() {
    const { t, locale } = useTranslation()
    const setLocale = useLocaleStore((s) => s.setLocale)
    const showError = useErrorToast()

    const fileRef = useRef<HTMLInputElement>(null)
    const [pendingKind, setPendingKind] = useState<ArchiveKind>('profiles')
    const [archive, setArchive] = useState<{ kind: ArchiveKind; file: File } | null>(null)

    function chooseArchive(kind: ArchiveKind) {
        setPendingKind(kind)
        fileRef.current?.click()
    }

    async function exportArchive(kind: ArchiveKind) {
        try {
            await downloadFile(`/api/system/export/${kind}`, `${kind}.zip`)
        } catch (e) {
            showError(e)
        }
    }

    const sections: Array<{ kind: ArchiveKind; icon: typeof Library; title: string; hint: string }> = [
        { kind: 'profiles', icon: Library, title: t('settings.profiles'), hint: t('settings.profilesHint') },
        { kind: 'projects', icon: FolderKanban, title: t('settings.projects'), hint: t('settings.projectsHint') },
    ]

    return (
        <div className="container mx-auto max-w-2xl space-y-4 py-8">
            <div className="mb-6">
                <h1 className="text-2xl font-semibold">{t('settings.title')}</h1>
                <p className="text-sm text-muted-foreground">{t('settings.subtitle')}</p>
            </div>

            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                        <Languages className="h-4 w-4" />
                        {t('settings.language')}
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    <div className="flex gap-2">
                        {LOCALES.map((l) => (
                            <Button key={l} variant={locale === l ? 'default' : 'outline'} onClick={() => setLocale(l)}>
                                {LANGUAGE_NAMES[l]}
                            </Button>
                        ))}
                    </div>
                </CardContent>
            </Card>

            {sections.map(({ kind, icon: Icon, title, hint }) => (
                <Card key={kind}>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Icon className="h-4 w-4" />
                            {title}
                        </CardTitle>
                        <CardDescription>{hint}</CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-wrap gap-2">
                        <Button variant="outline" onClick={() => void exportArchive(kind)}>
                            <Download className="h-4 w-4" />
                            {t('settings.export')}
                        </Button>
                        <Button variant="outline" onClick={() => chooseArchive(kind)}>
                            <Upload className="h-4 w-4" />
                            {t('settings.import')}
                        </Button>
                    </CardContent>
                </Card>
            ))}

            <input
                ref={fileRef}
                type="file"
                accept=".zip,application/zip"
                className="hidden"
                onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (fileRef.current) fileRef.current.value = ''
                    if (file) setArchive({ kind: pendingKind, file })
                }}
            />

            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                        <Info className="h-4 w-4" />
                        {t('settings.about')}
                    </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm text-muted-foreground">
                    <p>
                        <span className="font-medium text-foreground">{t('app.name')}</span> — {t('settings.description')}
                    </p>
                    <p>{t('settings.version', { version: pkg.version })}</p>
                </CardContent>
            </Card>

            <ArchiveImportDialog
                kind={archive?.kind ?? 'profiles'}
                file={archive?.file ?? null}
                open={archive !== null}
                onOpenChange={(open) => !open && setArchive(null)}
            />
        </div>
    )
}