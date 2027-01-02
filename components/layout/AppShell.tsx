'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AppWindow, Cable, FolderKanban, Library, Monitor, Moon, Settings, Sun, X } from 'lucide-react'
import { LOCALES } from '@core/models'
import type { OpenProjectSummary } from '@core/runtime/types'
import { useCloseProject } from '@lib/hooks'
import {
    countParkedUnwritten,
    countUnwritten,
    useLocaleStore,
    useOpenProjects,
    useOpenProjectsPolling,
    useProjectStore,
    useTheme,
} from '@lib/stores'
import { cn, openProjectWindow, projectInitials } from '@lib/utils'
import { useTranslation } from '@/messages'
import { ContextMenu } from '@components/canvas/ContextMenu'
import { LogoMark } from '@components/ui/logo'
import { Tip } from '@components/ui/tip'
import { UpdateNotice } from './UpdateNotice'

interface OpenItem {
    projectId: string
    name: string
    dirty: boolean
    summary: OpenProjectSummary | null
}

/** Рельс 56 px: разделы приложения, открытые проекты, тема и язык. Место — холсту. */
export function AppShell({ children }: { children: React.ReactNode }) {
    const { t, locale } = useTranslation()
    const pathname = usePathname()
    const setLocale = useLocaleStore((s) => s.setLocale)
    const { theme, setTheme } = useTheme()
    const closeProject = useCloseProject()
    const [menu, setMenu] = useState<{ x: number; y: number; item: OpenItem } | null>(null)

    // Открытые проекты (во всех окнах): к любому можно перейти, ничего не потеряв, — правки окна хранятся по проектам
    useOpenProjectsPolling()
    const open = useOpenProjects((s) => s.open)
    const currentId = useProjectStore((s) => (s.project ? s.projectId : null))
    const currentName = useProjectStore((s) => s.project?.meta.name ?? '')
    const currentUnsaved = useProjectStore((s) => s.dirty || countUnwritten(s) > 0)
    const items: OpenItem[] = open.map((p) => ({ projectId: p.projectId, name: p.name, dirty: p.dirty, summary: p }))
    // Проект этого окна — в списке сразу, не дожидаясь опроса
    if (currentId && !items.some((p) => p.projectId === currentId)) {
        items.unshift({ projectId: currentId, name: currentName, dirty: false, summary: null })
    }

    const describe = (item: OpenItem, unsaved: boolean) => {
        const s = item.summary
        const parts = [item.name]
        if (s?.simulation) parts.push(t('simulation.name').toLowerCase())
        else if (s && s.windows === 0) parts.push(t('shell.project.background'))
        else if (s && s.lines.total > 0) {
            parts.push(t('shell.project.lines', { connected: s.lines.connected, total: s.lines.total }))
            if (s.devices.total > 0) parts.push(t('shell.project.devices', { online: s.devices.online, total: s.devices.total }))
        }
        if (unsaved) parts.push(t('shell.unsaved').toLowerCase())
        return parts.join(' · ')
    }

    // Вход из сети: без меню — остальные страницы до входа недоступны
    if (pathname === '/login') return <main className="h-screen w-full overflow-auto">{children}</main>

    const navItems = [
        { href: '/', icon: FolderKanban, label: t('projects.title'), active: pathname === '/' },
        { href: '/catalog', icon: Library, label: t('catalog.title'), active: pathname.startsWith('/catalog') },
        { href: '/bench', icon: Cable, label: t('bench.title'), active: pathname.startsWith('/bench') },
        { href: '/settings', icon: Settings, label: t('settings.title'), active: pathname.startsWith('/settings') },
    ]

    // «Как в системе» переключается на противоположную той, что сейчас на экране
    const shownDark = () => document.documentElement.classList.contains('dark')
    const ThemeIcon = theme === 'system' ? Monitor : theme === 'dark' ? Moon : Sun
    const nextLocale = LOCALES[(LOCALES.indexOf(locale) + 1) % LOCALES.length]

    return (
        <div className="flex h-screen w-full">
            <UpdateNotice />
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

                {items.length > 0 && (
                    <>
                        <div className="my-1 h-px w-8 bg-border" />
                        <div
                            className="-mx-2 flex min-h-0 flex-col items-center gap-1 overflow-y-auto px-2 py-0.5"
                            role="list"
                            aria-label={t('shell.openProjects')}
                        >
                            {items.map((item) => {
                                const href = `/projects/${item.projectId}`
                                const unsaved =
                                    item.projectId === currentId ? currentUnsaved : item.dirty || countParkedUnwritten(item.projectId) > 0
                                return (
                                    <OpenProjectLink
                                        key={item.projectId}
                                        href={href}
                                        active={pathname === href}
                                        initials={projectInitials(item.name)}
                                        label={describe(item, unsaved)}
                                        dot={unsaved}
                                        background={item.summary?.windows === 0}
                                        closeLabel={t('shell.project.close')}
                                        onClose={() => void closeProject(item)}
                                        onMenu={(x, y) => setMenu({ x, y, item })}
                                    />
                                )
                            })}
                        </div>
                    </>
                )}

                <div className="mt-auto flex flex-col items-center gap-1">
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

            {menu && (
                <ContextMenu
                    x={menu.x}
                    y={menu.y}
                    title={menu.item.name}
                    onClose={() => setMenu(null)}
                    items={[
                        { label: t('shell.project.newWindow'), icon: AppWindow, onSelect: () => openProjectWindow(menu.item.projectId) },
                        'separator',
                        { label: t('shell.project.close'), icon: X, onSelect: () => void closeProject(menu.item) },
                    ]}
                />
            )}
        </div>
    )
}

interface OpenProjectLinkProps {
    href: string
    active: boolean
    initials: string
    label: string
    dot: boolean
    /** Не показан ни в одном окне: связь отключена, значок приглушён. */
    background: boolean
    closeLabel: string
    onClose: () => void
    onMenu: (x: number, y: number) => void
}

/** Открытый проект на рельсе: инициалы, точка «не сохранено», × при наведении, меню по правой кнопке. */
function OpenProjectLink({ href, active, initials, label, dot, background, closeLabel, onClose, onMenu }: OpenProjectLinkProps) {
    return (
        <div role="listitem" className="group/project relative">
            <Link
                href={href}
                aria-label={label}
                aria-current={active ? 'page' : undefined}
                onContextMenu={(e) => {
                    e.preventDefault()
                    onMenu(e.clientX, e.clientY)
                }}
                className={cn(
                    RAIL_ITEM,
                    active ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                )}
            >
                {active && <span className="absolute -left-2 top-2 h-6 w-[3px] rounded-r bg-primary" />}
                <span
                    className={cn(
                        'flex h-7 w-7 items-center justify-center rounded-md border text-2xs font-semibold tracking-tight',
                        active ? 'border-primary/50 bg-primary/15 text-foreground' : 'border-border bg-background',
                        background && !active && 'border-dashed opacity-70'
                    )}
                >
                    {initials}
                </span>
                {dot && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-status-warning ring-2 ring-card" />}
                <Tip label={label} side="right" />
            </Link>
            <button
                type="button"
                aria-label={`${closeLabel}: ${label}`}
                onClick={onClose}
                className="absolute -right-1 -top-1 hidden h-4 w-4 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-sm hover:text-foreground focus-visible:flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70 group-hover/project:flex"
            >
                <X className="h-2.5 w-2.5" />
            </button>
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
}

function RailLink({ href, active, icon: Icon, label }: RailLinkProps) {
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
