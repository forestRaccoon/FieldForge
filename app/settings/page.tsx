'use client'

import { useRef, useState } from 'react'
import { Download, FolderKanban, Languages, Library, Upload, type LucideIcon } from 'lucide-react'
import { LOCALES, type Locale } from '@core/models'
import { downloadFile, type ArchiveKind } from '@lib/api'
import { useLocaleStore } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Logo } from '@components/ui/logo'
import { ArchiveImportDialog } from '@components/settings/ArchiveImportDialog'
import { NetworkAccessCard } from '@components/settings/NetworkAccessCard'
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

    const sections: Array<{ kind: ArchiveKind; icon: LucideIcon; title: string; hint: string }> = [
        { kind: 'profiles', icon: Library, title: t('settings.profiles'), hint: t('settings.profilesHint') },
        { kind: 'projects', icon: FolderKanban, title: t('settings.projects'), hint: t('settings.projectsHint') },
    ]

    return (
        <div className="container mx-auto max-w-3xl py-8">
            <div className="mb-8">
                <h1 className="text-2xl font-semibold">{t('settings.title')}</h1>
                <p className="text-sm text-muted-foreground">{t('settings.subtitle')}</p>
            </div>

            {/* --- интерфейс --- */}
            <Section title={t('settings.section.interface')}>
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card/60 p-4">
                    <div className="flex items-center gap-3">
                        <IconTile icon={Languages} />
                        <div>
                            <div className="text-sm font-medium">{t('settings.language')}</div>
                            <div className="text-xs text-muted-foreground">{t('settings.languageHint')}</div>
                        </div>
                    </div>
                    <div role="radiogroup" aria-label={t('settings.language')} className="flex rounded-lg border bg-background/60 p-0.5">
                        {LOCALES.map((l) => (
                            <button
                                key={l}
                                type="button"
                                role="radio"
                                aria-checked={locale === l}
                                onClick={() => setLocale(l)}
                                className={cn(
                                    'rounded-md px-3 py-1.5 text-sm transition-colors',
                                    locale === l
                                        ? 'bg-primary text-primary-foreground shadow-sm'
                                        : 'text-muted-foreground hover:text-foreground'
                                )}
                            >
                                {LANGUAGE_NAMES[l]}
                            </button>
                        ))}
                    </div>
                </div>
            </Section>

            {/* --- сетевой доступ --- */}
            <Section title={t('settings.section.network')}>
                <NetworkAccessCard />
            </Section>

            {/* --- данные --- */}
            <Section title={t('settings.section.data')}>
                <div className="grid gap-3 sm:grid-cols-2">
                    {sections.map(({ kind, icon, title, hint }) => (
                        <div key={kind} className="flex flex-col rounded-xl border bg-card/60 p-4">
                            <div className="mb-2 flex items-center gap-3">
                                <IconTile icon={icon} />
                                <div className="text-sm font-medium">{title}</div>
                            </div>
                            <p className="mb-4 flex-1 text-xs leading-relaxed text-muted-foreground">{hint}</p>
                            <div className="grid grid-cols-2 gap-2">
                                <Button variant="outline" size="sm" onClick={() => void exportArchive(kind)}>
                                    <Download className="h-3.5 w-3.5" />
                                    {t('settings.exportShort')}
                                </Button>
                                <Button variant="outline" size="sm" onClick={() => chooseArchive(kind)}>
                                    <Upload className="h-3.5 w-3.5" />
                                    {t('settings.importShort')}
                                </Button>
                            </div>
                        </div>
                    ))}
                </div>
            </Section>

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

            {/* --- о программе --- */}
            <Section title={t('settings.about')}>
                <div className="relative overflow-hidden rounded-xl border bg-card/60 p-5">
                    <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-cyan-500/10 blur-3xl" />
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <Logo height={30} />
                        <span className="rounded-full border bg-background/60 px-2.5 py-0.5 font-mono text-xs text-muted-foreground">
                            {t('settings.version', { version: pkg.version })}
                        </span>
                    </div>
                    <p className="mt-3 max-w-xl text-sm text-muted-foreground">{t('settings.description')}</p>
                    <div className="mt-4 space-y-1 border-t pt-3 text-xs text-muted-foreground">
                        <div>
                            © 2026 {pkg.author.name} ·{' '}
                            <a href={`mailto:${pkg.author.email}`} target="_blank" rel="noreferrer" className="hover:text-foreground hover:underline">
                                {pkg.author.email}
                            </a>{' '}
                            ·{' '}
                            <a href={pkg.author.url} target="_blank" rel="noreferrer" className="hover:text-foreground hover:underline">
                                {pkg.author.url.replace('https://', '')}
                            </a>
                        </div>
                        <div>{t('settings.rights')}</div>
                    </div>
                </div>
            </Section>

            <ArchiveImportDialog
                kind={archive?.kind ?? 'profiles'}
                file={archive?.file ?? null}
                open={archive !== null}
                onOpenChange={(open) => !open && setArchive(null)}
            />
        </div>
    )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="mb-8">
            <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</h2>
            {children}
        </section>
    )
}

function IconTile({ icon: Icon }: { icon: LucideIcon }) {
    return (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-primary/5 text-foreground/80">
            <Icon className="h-4 w-4" />
        </span>
    )
}
