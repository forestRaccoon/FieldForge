'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { FolderKanban, FolderOpen, Library, Monitor, Moon, Settings, Sun } from 'lucide-react'
import { LOCALES } from '@core/models'
import { countEdits, useLocaleStore, useProjectStore, useTheme } from '@lib/stores'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { LogoMark } from '@components/ui/logo'
import { Tip } from '@components/ui/tip'

/** Рельс 56 px: разделы приложения, открытый проект, тема и язык. Место — холсту. */
export function AppShell({ children }: { children: React.ReactNode }) {
    const { t, locale } = useTranslation()
    const pathname = usePathname()
    const setLocale = useLocaleStore((s) => s.setLocale)
    const { theme, setTheme } = useTheme()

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

    // «Как в системе» переключается на противоположную той, что сейчас на экране
    const shownDark = () => document.documentElement.classList.contains('dark')
    const ThemeIcon = theme === 'system' ? Monitor : theme === 'dark' ? Moon : Sun
    const nextLocale = LOCALES[(LOCALES.indexOf(locale) + 1) % LOCALES.length]

    return (
        <div className="flex h-screen w-full">
            <aside className="flex w-14 shrink-0 flex-col items-center gap-1 border-r bg-card py-2">
                <Link
                    href="/"
                    aria-label={t('app.name')}
                    className="mb-2 rounded-md p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
                >
                    <LogoMark size={30} />
                </Link>

                <nav className="flex flex-col items-center gap-1">
                    {navItems.map((item) => (
                        <RailLink key={item.href} href={item.href} active={item.active} icon={item.icon} label={item.label} />
                    ))}
                </nav>

                <div className="mt-auto flex flex-col items-center gap-1">
                    {openHref && openName && (
                        <RailLink
                            href={openHref}
                            active={pathname === openHref}
                            icon={FolderOpen}
                            label={`${t('shell.openProject')}: ${openName}${unsaved ? ` — ${t('shell.unsaved').toLowerCase()}` : ''}`}
                            dot={unsaved}
                        />
                    )}
                    <div className="my-1 h-px w-8 bg-border" />
                    <RailButton
                        label={t(theme === 'system' ? 'shell.theme.system' : theme === 'dark' ? 'shell.theme.dark' : 'shell.theme.light')}
                        onClick={() => setTheme(shownDark() ? 'light' : 'dark')}
                    >
                        <ThemeIcon className="h-[18px] w-[18px]" />
                    </RailButton>
                    <RailButton label={`${t('shell.language')}: ${nextLocale.toUpperCase()}`} onClick={() => setLocale(nextLocale)}>
                        <span className="text-xs font-semibold uppercase">{locale}</span>
                    </RailButton>
                </div>
            </aside>

            <main className="min-w-0 flex-1 overflow-auto">{children}</main>
        </div>
    )
}

const RAIL_ITEM =
    'group/tip relative flex h-10 w-10 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70'

interface RailLinkProps {
    href: string
    active: boolean
    icon: React.ComponentType<{ className?: string }>
    label: string
    /** Жёлтая точка: есть несохранённое. */
    dot?: boolean
}

function RailLink({ href, active, icon: Icon, label, dot }: RailLinkProps) {
    return (
        <Link
            href={href}
            aria-label={label}
            aria-current={active ? 'page' : undefined}
            className={cn(
                RAIL_ITEM,
                active ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
            )}
        >
            {active && <span className="absolute -left-2 top-2 h-6 w-[3px] rounded-r bg-primary" />}
            <Icon className="h-[18px] w-[18px]" />
            {dot && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-status-warning ring-2 ring-card" />}
            <Tip label={label} side="right" />
        </Link>
    )
}

function RailButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
    return (
        <button
            type="button"
            aria-label={label}
            onClick={onClick}
            className={cn(RAIL_ITEM, 'text-muted-foreground hover:bg-accent/60 hover:text-foreground')}
        >
            {children}
            <Tip label={label} side="right" />
        </button>
    )
}
