import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import { Toaster } from 'sonner'
import { AppShell } from '@components/layout/AppShell'
import './globals.css'

const inter = Inter({ subsets: ['latin', 'cyrillic'] })

export const metadata: Metadata = {
    title: 'FieldForge',
    description: 'Конфигуратор Modbus-устройств',
}

export default function RootLayout({
                                       children,
                                   }: {
    children: React.ReactNode
}) {
    return (
        <html lang="ru" className="dark">
        <body className={inter.className}>
        <AppShell>{children}</AppShell>
        <Toaster position="bottom-right" richColors closeButton />
        </body>
        </html>
    )
}