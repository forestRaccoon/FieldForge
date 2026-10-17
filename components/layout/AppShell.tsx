'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { FolderKanban, FolderOpen, Library, Settings } from 'lucide-react'
import { LOCALES } from '@core/models'
import { countEdits, useLocaleStore, useProjectStore } from '@lib/stores'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Logo } from '@components/ui/logo'

export function AppShell({ children }: { children: React.ReactNode }) {
    const { t, locale } = useTranslation()
    const pathname = usePathname()
    const setLocale = useLocaleStore((s) => s.setLocale)

    // Открытый проект: к нему можно вернуться из каталога или настроек, ничего не потеряв
    const openId = useProjectStore((s) => (s.project ? s.projectId : null))
    const openName = useProjectStore((s) => s.project?.meta.name ?? null)
    const unsaved = useProjectStore((s) => s.dirty || countEdits(s.edits) > 0)
    const openHref = openId ? `/projects/${openId}` : null

    // Вход из сети: без меню — остальные страницы до входа недоступны
    if (pathname === '/login') return <main className="h-screen w-full overflow-auto">{children}</main>

    const navItems = [
        { href: '/', icon: FolderKanban, label: t('projects.title'), active: pathname === '/' },
        { href: '/catalog', icon: Library, label: t('catalog.title'), active: pathname.startsWith('/catalog') },
        { href: '/settings', icon: Settings, label: t('settings.title'), active: pathname.startsWith('/settings') },
    ]

    return (
        <div className="flex h-screen w-full">
            <aside className="flex w-56 shrink-0 flex-col border-r bg-card">
                <div className="flex h-14 items-center border-b px-4">
                    <Link href="/" className="inline-flex items-center" aria-label={t('app.name')}>
                        <Logo height={36} alt={t('app.name')} />
                    </Link>
                </div>

                <nav className="space-y-1 p-2">
                    {navItems.map((item) => (
                        <NavLink key={item.href} href={item.href} active={item.active} icon={item.icon}>
                            {item.label}
                        </NavLink>
                    ))}
                </nav>

                {openHref && openName && (
                    <div className="border-t p-2">
                        <div className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                            {t('shell.openProject')}
                        </div>
                        <NavLink href={openHref} active={pathname === openHref} icon={FolderOpen}>
                            <span className="truncate">{openName}</span>
                            {unsaved && (
                                <span
                                    title={t('shell.unsaved')}
                                    className="ml-auto h-2 w-2 shrink-0 rounded-full bg-status-warning"
                                />
                            )}
                        </NavLink>
                    </div>
                )}

                <div className="mt-auto flex items-center gap-1 border-t p-3 text-xs">
                    <span className="mr-auto text-muted-foreground">{t('shell.language')}</span>
                    {LOCALES.map((l) => (
                        <button
                            key={l}
                            type="button"
                            onClick={() => setLocale(l)}
                            className={cn(
                                'rounded px-2 py-1 font-medium uppercase transition-colors',
                                l === locale ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:text-foreground'
                            )}
                        >
                            {l}
                        </button>
                    ))}
                </div>
            </aside>

            <main className="flex-1 overflow-auto">{children}</main>
        </div>
    )
}

interface NavLinkProps {
    href: string
    active: boolean
    icon: React.ComponentType<{ className?: string }>
    children: React.ReactNode
}

function NavLink({ href, active, icon: Icon, children }: NavLinkProps) {
    return (
        <Link
            href={href}
            className={cn(
                'flex items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors',
                active
                    ? 'bg-accent font-medium text-accent-foreground'
                    : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
            )}
        >
            <Icon className="h-4 w-4 shrink-0" />
            {children}
        </Link>
    )
}