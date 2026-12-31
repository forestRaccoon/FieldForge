import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { IBM_Plex_Mono, IBM_Plex_Sans } from 'next/font/google'
import { AppShell } from '@components/layout/AppShell'
import { ClientProviders } from '@components/layout/ClientProviders'
import { LOCALE_COOKIE, parseLocale } from '@lib/i18n/locale'
import { SYSTEM_THEME_SCRIPT, THEME_COOKIE, parseTheme } from '@lib/theme'
import { cn } from '@lib/utils'
import './globals.css'

// Шрифты встраиваются в сборку (next/font): на объекте без интернета выглядят так же
const sans = IBM_Plex_Sans({ subsets: ['latin', 'cyrillic'], weight: ['400', '500', '600', '700'], variable: '--font-sans' })
const mono = IBM_Plex_Mono({ subsets: ['latin', 'cyrillic'], weight: ['400', '500', '600'], variable: '--font-mono' })

export const metadata: Metadata = {
    title: 'FieldForge',
    description: 'Конфигуратор промышленных устройств: Modbus, CANopen, BACnet',
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
    const jar = await cookies()
    const locale = parseLocale(jar.get(LOCALE_COOKIE)?.value)
    const theme = parseTheme(jar.get(THEME_COOKIE)?.value)

    return (
        // suppressHydrationWarning: при теме «как в системе» класс dark ставит скрипт ниже, до React
        <html lang={locale} className={cn(sans.variable, mono.variable, theme === 'dark' && 'dark')} suppressHydrationWarning>
        <head>{theme === 'system' && <script dangerouslySetInnerHTML={{ __html: SYSTEM_THEME_SCRIPT }} />}</head>
        <body>
        <ClientProviders locale={locale} theme={theme}>
            <AppShell>{children}</AppShell>
        </ClientProviders>
        </body>
        </html>
    )
}
