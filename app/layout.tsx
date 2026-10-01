import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { Inter } from 'next/font/google'
import { AppShell } from '@components/layout/AppShell'
import { ClientProviders } from '@components/layout/ClientProviders'
import { LOCALE_COOKIE, parseLocale } from '@lib/i18n/locale'
import './globals.css'

const inter = Inter({ subsets: ['latin', 'cyrillic'] })

export const metadata: Metadata = {
    title: 'FieldForge',
    description: 'Конфигуратор промышленных устройств: Modbus, CANopen, BACnet',
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
    const locale = parseLocale((await cookies()).get(LOCALE_COOKIE)?.value)

    return (
        <html lang={locale} className="dark">
        <body className={inter.className}>
        <ClientProviders locale={locale}>
            <AppShell>{children}</AppShell>
        </ClientProviders>
        </body>
        </html>
    )
}