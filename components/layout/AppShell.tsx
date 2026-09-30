'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { FolderKanban, Library, Settings } from 'lucide-react'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Logo } from '@components/ui/logo'

export function AppShell({ children }: { children: React.ReactNode }) {
    const { t } = useTranslation()
    const pathname = usePathname()

    const navItems = [
        { href: '/', icon: FolderKanban, label: t('projects.title') },
        { href: '/catalog', icon: Library, label: t('catalog.title') },
        { href: '/settings', icon: Settings, label: t('settings.title') },
    ]

    return (
        <div className="flex h-screen w-full">
            {/* Сайдбар */}
            <aside className="w-56 border-r bg-card flex flex-col">
                <div className="h-14 flex items-center px-4 border-b">
                    <Link
                        href="/"
                        className="inline-flex items-center"
                        aria-label={t('app.name')}
                    >
                        <Logo height={36} alt={t('app.name')} />
                    </Link>
                </div>

                <nav className="flex-1 p-2 space-y-1">
                    {navItems.map((item) => {
                        const Icon = item.icon
                        const active =
                            item.href === '/'
                                ? pathname === '/'
                                : pathname.startsWith(item.href)

                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                className={cn(
                                    'flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors',
                                    active
                                        ? 'bg-accent text-accent-foreground font-medium'
                                        : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
                                )}
                            >
                                <Icon className="h-4 w-4" />
                                {item.label}
                            </Link>
                        )
                    })}
                </nav>
            </aside>

            {/* Контент */}
            <main className="flex-1 overflow-auto">{children}</main>
        </div>
    )
}