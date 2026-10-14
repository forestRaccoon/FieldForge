'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@lib/utils'

// =============================================================================
// КОНТЕКСТНОЕ МЕНЮ С ВЛОЖЕННЫМИ ПОДМЕНЮ (появляется справа от курсора)
// =============================================================================

export interface MenuItem {
    label: string
    icon?: React.ComponentType<{ className?: string }>
    /** Цветная метка слева (цвет протокола). */
    color?: string
    hint?: string
    disabled?: boolean
    danger?: boolean
    onSelect?: () => void
    items?: MenuEntry[]
}

export type MenuEntry = MenuItem | 'separator'

interface ContextMenuProps {
    x: number
    y: number
    title?: string
    items: MenuEntry[]
    onClose: () => void
}

export function ContextMenu({ x, y, title, items, onClose }: ContextMenuProps) {
    const ref = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const down = (e: MouseEvent) => {
            if (!ref.current?.contains(e.target as Node)) onClose()
        }
        const key = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose()
        }
        window.addEventListener('mousedown', down)
        window.addEventListener('keydown', key)
        window.addEventListener('blur', onClose)
        return () => {
            window.removeEventListener('mousedown', down)
            window.removeEventListener('keydown', key)
            window.removeEventListener('blur', onClose)
        }
    }, [onClose])

    return (
        <div ref={ref} onContextMenu={(e) => e.preventDefault()}>
            <MenuPanel left={x + 4} top={y} title={title} items={items} onClose={onClose} />
        </div>
    )
}

interface MenuPanelProps {
    left: number
    top: number
    title?: string
    items: MenuEntry[]
    onClose: () => void
}

/** Панель держится в пределах окна: не помещается справа — открывается слева. */
function MenuPanel({ left, top, title, items, onClose }: MenuPanelProps) {
    const ref = useRef<HTMLDivElement>(null)
    const [pos, setPos] = useState({ left, top })
    const [open, setOpen] = useState<number | null>(null)
    const [sub, setSub] = useState<{ left: number; top: number } | null>(null)

    useLayoutEffect(() => {
        const el = ref.current
        if (!el) return
        const r = el.getBoundingClientRect()
        setPos({
            left: left + r.width > window.innerWidth - 8 ? Math.max(8, left - r.width - 8) : left,
            top: top + r.height > window.innerHeight - 8 ? Math.max(8, window.innerHeight - r.height - 8) : top,
        })
    }, [left, top])

    function hover(index: number, item: MenuItem, el: HTMLElement) {
        if (!item.items || item.disabled) {
            setOpen(null)
            return
        }
        const r = el.getBoundingClientRect()
        setOpen(index)
        setSub({ left: r.right + 2, top: r.top - 4 })
    }

    return (
        <>
            <div
                ref={ref}
                role="menu"
                style={{ left: pos.left, top: pos.top }}
                className="fixed z-50 min-w-48 max-w-72 rounded-md border border-border bg-popover/95 p-1 text-sm text-popover-foreground shadow-xl shadow-black/50 backdrop-blur"
            >
                {title && (
                    <div className="truncate px-2 pb-1 pt-0.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                        {title}
                    </div>
                )}
                {items.map((entry, i) =>
                    entry === 'separator' ? (
                        <div key={`s${i}`} className="my-1 h-px bg-border" />
                    ) : (
                        <button
                            key={`${i}${entry.label}`}
                            type="button"
                            role="menuitem"
                            disabled={entry.disabled}
                            onMouseEnter={(e) => hover(i, entry, e.currentTarget)}
                            onClick={() => {
                                if (entry.items) return
                                onClose()
                                entry.onSelect?.()
                            }}
                            className={cn(
                                'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left outline-none',
                                'hover:bg-accent focus-visible:bg-accent disabled:pointer-events-none disabled:opacity-40',
                                open === i && 'bg-accent',
                                entry.danger && 'text-destructive'
                            )}
                        >
                            {entry.color ? (
                                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: entry.color }} />
                            ) : entry.icon ? (
                                <entry.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                            ) : (
                                <span className="w-4 shrink-0" />
                            )}
                            <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                            {entry.hint && <span className="shrink-0 text-xs text-muted-foreground">{entry.hint}</span>}
                            {entry.items && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                        </button>
                    )
                )}
            </div>
            {open !== null && sub && (() => {
                const entry = items[open]
                return entry !== 'separator' && entry.items ? (
                    <MenuPanel key={open} left={sub.left} top={sub.top} items={entry.items} onClose={onClose} />
                ) : null
            })()}
        </>
    )
}
