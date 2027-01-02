'use client'

import { useMemo } from 'react'
import { useRouter } from 'next/navigation'
import {
    Activity,
    BookOpen,
    Cable,
    ClipboardCheck,
    Download,
    FlaskConical,
    Home,
    Keyboard,
    LayoutDashboard,
    LayoutGrid,
    Link as LinkIcon,
    Map as MapIcon,
    Maximize,
    Monitor,
    Moon,
    Plus,
    Radar,
    Redo2,
    Save,
    Settings,
    Settings2,
    StickyNote,
    Sun,
    Undo2,
    Unlink,
} from 'lucide-react'
import { PROTOCOL_COLORS, PROTOCOL_INFO, describeLink, formatDeviceAddress, type ProjectEnvironment } from '@core/models'
import { getLines, isLineUp, useProjectStore, useSimulated, useTheme, useUIStore } from '@lib/stores'
import { useProjectCommands } from '@lib/hooks'
import { useTranslation } from '@/messages'
import { Palette, type PaletteItem } from './Palette'
import { CATEGORY_ICONS, UnknownIcon } from './icons'

/** Подпись линии: имя (если задано), протокол и канал — в поиске, палитре команд и на рамке линии. */
export function lineLabel(env: ProjectEnvironment): string {
    return [env.name, PROTOCOL_INFO[env.kind].label, describeLink(env.link)].filter(Boolean).join(' · ')
}

/** Действия схемы, которые палитра вызывает (остальные команды она выполняет сама). */
export interface CanvasCommands {
    addDevice: () => void
    addNote: () => void
    arrange: () => void
    fit: () => void
    focusDevice: (id: string) => void
    diagnostics: (environmentId: string) => void
    scan: (environmentId: string) => void
    lineSettings: (environmentId: string) => void
    keys: () => void
}

/** Палитра команд (Ctrl+K): действия схемы, связь по линиям, устройства, проект и приложение — поиском с клавиатуры. */
export function CommandPalette({
    open,
    onOpenChange,
    commands,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    commands: CanvasCommands
}) {
    const { t } = useTranslation()
    const router = useRouter()
    const { setTheme } = useTheme()
    const project = useProjectStore((s) => s.project)
    const connections = useProjectStore((s) => s.connections)
    const simulated = useSimulated()
    const { save, travel, setAllConnections, toggleSimulation, exportProject } = useProjectCommands()

    const { items, run } = useMemo(() => {
        const actions = new Map<string, () => void>()
        const items: PaletteItem[] = []
        const add = (item: PaletteItem, action: () => void) => {
            items.push(item)
            actions.set(item.id, action)
        }
        if (!open || !project) return { items, run: actions }

        const canvas = t('cmd.group.canvas')
        add({ id: 'add-device', label: t('cmd.addDevice'), group: canvas, icon: Plus }, commands.addDevice)
        add({ id: 'add-note', label: t('cmd.addNote'), group: canvas, icon: StickyNote }, commands.addNote)
        add({ id: 'arrange', label: t('cmd.arrange'), group: canvas, icon: LayoutGrid }, commands.arrange)
        add({ id: 'fit', label: t('cmd.fit'), group: canvas, icon: Maximize }, commands.fit)
        add({ id: 'minimap', label: t('cmd.minimap'), group: canvas, icon: MapIcon }, () => useUIStore.getState().toggleMinimap())
        add({ id: 'monitor', label: t('cmd.monitor'), group: canvas, icon: LayoutDashboard }, () =>
            useUIStore.getState().setProjectView('monitor')
        )

        const link = t('cmd.group.link')
        if (project.environments.length > 0) {
            add({ id: 'connect-all', label: t('cmd.connectAll'), group: link, icon: LinkIcon }, () => void setAllConnections(true))
            add({ id: 'disconnect-all', label: t('cmd.disconnectAll'), group: link, icon: Unlink }, () => void setAllConnections(false))
            add({ id: 'simulation', label: t(simulated ? 'cmd.simulationOff' : 'cmd.simulationOn'), group: link, icon: FlaskConical }, () => void toggleSimulation())
        }
        for (const env of project.environments) {
            const line = lineLabel(env)
            const color = PROTOCOL_COLORS[env.kind]
            add({ id: `diag:${env.id}`, label: t('cmd.diagnostics', { line }), group: link, icon: Activity, color }, () =>
                commands.diagnostics(env.id)
            )
            if (isLineUp(connections[env.id])) {
                add({ id: `scan:${env.id}`, label: t('cmd.scan', { line }), group: link, icon: Radar, color }, () => commands.scan(env.id))
            }
            add({ id: `line:${env.id}`, label: t('cmd.lineSettings', { line }), group: link, icon: Settings2, color }, () =>
                commands.lineSettings(env.id)
            )
        }

        const devices = t('cmd.group.devices')
        const profiles = useProjectStore.getState().profiles
        const lines = getLines(project)
        for (const d of project.devices) {
            const env = project.environments.find((e) => e.id === lines.get(d.id))
            const profile = d.profileRef ? profiles[d.profileRef] : undefined
            add(
                {
                    id: `dev:${d.id}`,
                    label: d.name,
                    detail: [profile?.model, env && d.address ? formatDeviceAddress(d.address, env) : null].filter(Boolean).join(' · '),
                    group: devices,
                    icon: profile ? CATEGORY_ICONS[profile.category] : UnknownIcon,
                    color: env ? PROTOCOL_COLORS[env.kind] : undefined,
                    keywords: profile ? `${profile.vendor} ${profile.model}` : undefined,
                },
                () => commands.focusDevice(d.id)
            )
        }

        const proj = t('cmd.group.project')
        add({ id: 'save', label: t('cmd.save'), detail: 'Ctrl+S', group: proj, icon: Save }, () => void save())
        add({ id: 'undo', label: t('cmd.undo'), detail: 'Ctrl+Z', group: proj, icon: Undo2 }, () => void travel('undo'))
        add({ id: 'redo', label: t('cmd.redo'), detail: 'Ctrl+Y', group: proj, icon: Redo2 }, () => void travel('redo'))
        add({ id: 'export', label: t('cmd.export'), group: proj, icon: Download }, () => void exportProject())
        add({ id: 'report', label: t('report.title'), group: proj, icon: ClipboardCheck }, () => useUIStore.getState().setReportOpen(true))

        const app = t('cmd.group.app')
        add({ id: 'home', label: t('cmd.home'), group: app, icon: Home }, () => router.push('/'))
        add({ id: 'catalog', label: t('cmd.catalog'), group: app, icon: BookOpen }, () => router.push('/catalog'))
        add({ id: 'bench', label: t('bench.title'), group: app, icon: Cable }, () => router.push('/bench'))
        add({ id: 'settings', label: t('cmd.settings'), group: app, icon: Settings }, () => router.push('/settings'))
        add({ id: 'theme-light', label: t('cmd.theme.light'), group: app, icon: Sun }, () => setTheme('light'))
        add({ id: 'theme-dark', label: t('cmd.theme.dark'), group: app, icon: Moon }, () => setTheme('dark'))
        add({ id: 'theme-system', label: t('cmd.theme.system'), group: app, icon: Monitor }, () => setTheme('system'))
        add({ id: 'keys', label: t('cmd.keys'), detail: 'F1', group: app, icon: Keyboard }, commands.keys)
        return { items, run: actions }
    }, [open, project, connections, commands, t, router, setTheme, save, travel, setAllConnections, simulated, toggleSimulation, exportProject])

    return (
        <Palette
            open={open}
            onOpenChange={onOpenChange}
            title={t('cmd.title')}
            placeholder={t('cmd.search')}
            empty={t('cmd.empty')}
            keys={t('cmd.hint')}
            items={items}
            onPick={(id) => run.get(id)?.()}
        />
    )
}
