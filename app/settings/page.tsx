'use client'

import { useTranslation } from '@/messages'
import { useLocaleStore, type Locale } from '@lib/stores'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { AppShell } from '@components/layout/AppShell'

export default function SettingsPage() {
    const { t } = useTranslation()
    const locale = useLocaleStore((s) => s.locale)
    const setLocale = useLocaleStore((s) => s.setLocale)

    const languages: Array<{ value: Locale; label: string }> = [
        { value: 'ru', label: 'Русский' },
        { value: 'en', label: 'English' },
    ]

    return (
        <AppShell>
            <div className="container mx-auto py-8 max-w-2xl">
                <h1 className="text-2xl font-semibold mb-6">{t('settings.title')}</h1>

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

                <Card className="mt-4">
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