'use client'

import { useReactFlow, useStore } from '@xyflow/react'
import { Keyboard, LayoutGrid, Map as MapIcon, Maximize, Minus, Plus, Search, StickyNote } from 'lucide-react'
import { useUIStore } from '@lib/stores'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Tip } from '@components/ui/tip'

interface CanvasToolbarProps {
    onAddDevice: () => void
    onAddNote: () => void
    onArrange: () => void
    onFind: () => void
    onKeys: () => void
}

/** Плавающая панель внизу схемы: добавить, упорядочить, найти, масштаб. */
export function CanvasToolbar({ onAddDevice, onAddNote, onArrange, onFind, onKeys }: CanvasToolbarProps) {
    const { t } = useTranslation()
    const flow = useReactFlow()
    const zoom = useStore((s) => s.transform[2])
    const minimap = useUIStore((s) => s.minimap)

    return (
        <div
            role="toolbar"
            aria-label={t('canvas.tool.label')}
            className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border bg-card p-1 shadow-float"
        >
            <button
                type="button"
                onClick={onAddDevice}
                aria-label={t('canvas.tool.deviceHint')}
                className="group/tip relative flex h-8 items-center gap-1.5 rounded-md bg-primary px-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:ring-offset-1 focus-visible:ring-offset-card"
            >
                <Plus className="h-4 w-4" />
                {t('canvas.tool.device')}
            </button>
            <Tool label={t('canvas.tool.note')} onClick={onAddNote}>
                <StickyNote className="h-4 w-4" />
            </Tool>
            <Divider />
            <Tool label={t('canvas.menu.arrange')} onClick={onArrange}>
                <LayoutGrid className="h-4 w-4" />
            </Tool>
            <Tool label={`${t('canvas.tool.find')} · Ctrl+F`} onClick={onFind}>
                <Search className="h-4 w-4" />
            </Tool>
            <Tool label={t('canvas.tool.minimap')} pressed={minimap} onClick={useUIStore.getState().toggleMinimap}>
                <MapIcon className="h-4 w-4" />
            </Tool>
            <Divider />
            <Tool label={t('canvas.tool.zoomOut')} onClick={() => void flow.zoomOut({ duration: 150 })}>
                <Minus className="h-4 w-4" />
            </Tool>
            <button
                type="button"
                onClick={() => void flow.zoomTo(1, { duration: 150 })}
                aria-label={t('canvas.tool.zoomReset')}
                className="group/tip relative h-8 w-12 rounded-md font-mono text-xs tabular-nums text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
            >
                {Math.round(zoom * 100)}%
                <Tip label={t('canvas.tool.zoomReset')} />
            </button>
            <Tool label={t('canvas.tool.zoomIn')} onClick={() => void flow.zoomIn({ duration: 150 })}>
                <Plus className="h-4 w-4" />
            </Tool>
            <Tool label={t('canvas.menu.fit')} onClick={() => void flow.fitView({ padding: 0.2, duration: 300 })}>
                <Maximize className="h-4 w-4" />
            </Tool>
            <Divider />
            <Tool label={`${t('canvas.keys.title')} · F1`} onClick={onKeys}>
                <Keyboard className="h-4 w-4" />
            </Tool>
        </div>
    )
}

function Tool({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick: () => void; children: React.ReactNode }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={label}
            aria-pressed={pressed}
            className={cn(
                'group/tip relative flex h-8 w-8 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70',
                pressed ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
            )}
        >
            {children}
            <Tip label={label} />
        </button>
    )
}

function Divider() {
    return <span aria-hidden className="mx-1 h-5 w-px bg-border" />
}
