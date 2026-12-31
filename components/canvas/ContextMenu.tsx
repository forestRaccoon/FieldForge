'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@lib/utils'

// =============================================================================
// КОНТЕКСТНОЕ МЕНЮ С ВЛОЖЕННЫМИ ПОДМЕНЮ (появляется справа от курсора)
// Им же открываются меню кнопок «⋯»: координаты — нижний левый угол кнопки.
// =============================================================================

export interface MenuItem {
    label: string
    icon?: React.ComponentType<{ className?: string }>
    /** Цветная метка слева (цвет протокола). */
    color?: string
    hint?: string
    disabled?: boolean
    danger?: boolean
    /** Отметка ✓ слева (включённый режим). */
    checked?: boolean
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
    /** ← в подменю: вернуться к родительскому пункту. */
    onBack?: () => void
}

/** Панель держится в пределах окна: не помещается справа — открывается слева. */
function MenuPanel({ left, top, title, items, onClose, onBack }: MenuPanelProps) {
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

    // Фокус на первый пункт: меню сразу управляется клавиатурой
    useEffect(() => {
        ref.current?.querySelector<HTMLElement>('[role=menuitem]:not(:disabled)')?.focus()
    }, [])

    function openSub(index: number, item: MenuItem, el: HTMLElement) {
        if (!item.items || item.disabled) {
            setOpen(null)
            return
        }
        const r = el.getBoundingClientRect()
        setOpen(index)
        setSub({ left: r.right + 2, top: r.top - 4 })
    }

    function keyNav(e: React.KeyboardEvent<HTMLDivElement>) {
        const list = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)')]
        const at = list.indexOf(document.activeElement as HTMLElement)
        const index = at >= 0 ? Number(list[at].dataset.index) : -1
        const entry = index >= 0 ? items[index] : undefined
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            const step = e.key === 'ArrowDown' ? 1 : -1
            list[(at + step + list.length) % list.length]?.focus()
        } else if (e.key === 'ArrowRight' && entry && entry !== 'separator' && entry.items) {
            openSub(index, entry, list[at])
        } else if (e.key === 'ArrowLeft' && onBack) {
            onBack()
        } else {
            return
        }
        e.preventDefault()
        e.stopPropagation()
    }

    return (
        <>
            <div
                ref={ref}
                role="menu"
                aria-label={title}
                style={{ left: pos.left, top: pos.top }}
                onKeyDown={keyNav}
                className="fixed z-50 min-w-48 max-w-72 rounded-md border bg-popover p-1 text-sm text-popover-foreground shadow-float"
            >
                {title && <div className="truncate px-2 pb-1 pt-0.5 text-xs text-muted-foreground">{title}</div>}
                {items.map((entry, i) =>
                    entry === 'separator' ? (
                        <div key={`s${i}`} role="separator" className="-mx-1 my-1 h-px bg-border" />
                    ) : (
                        <button
                            key={`${i}${entry.label}`}
                            type="button"
                            role="menuitem"
                            data-index={i}
                            aria-haspopup={entry.items ? 'menu' : undefined}
                            aria-expanded={entry.items ? open === i : undefined}
                            disabled={entry.disabled}
                            onMouseEnter={(e) => openSub(i, entry, e.currentTarget)}
                            onClick={(e) => {
                                if (entry.items) return openSub(i, entry, e.currentTarget)
                                onClose()
                                entry.onSelect?.()
                            }}
                            className={cn(
                                'flex w-full items-center gap-2 rounded-[4px] px-2 py-1.5 text-left outline-none',
                                'hover:bg-accent focus-visible:bg-accent disabled:pointer-events-none disabled:opacity-40',
                                open === i && 'bg-accent',
                                entry.danger && 'text-destructive'
                            )}
                        >
                            {entry.color ? (
                                <span className="mx-[3px] h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: entry.color }} />
                            ) : entry.icon ? (
                                <entry.icon className={cn('h-4 w-4 shrink-0', entry.danger ? 'text-destructive' : 'text-muted-foreground')} />
                            ) : (
                                <span className="w-4 shrink-0 text-center text-primary">{entry.checked ? '✓' : ''}</span>
                            )}
                            <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                            {entry.hint && <span className="shrink-0 pl-3 font-mono text-2xs text-muted-foreground">{entry.hint}</span>}
                            {entry.items && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                        </button>
                    )
                )}
            </div>
            {open !== null && sub && (() => {
                const entry = items[open]
                return entry !== 'separator' && entry.items ? (
                    <MenuPanel
                        key={open}
                        left={sub.left}
                        top={sub.top}
                        items={entry.items}
                        onClose={onClose}
                        onBack={() => {
                            setOpen(null)
                            ref.current?.querySelector<HTMLElement>(`[data-index="${open}"]`)?.focus()
                        }}
                    />
                ) : null
            })()}
        </>
    )
}
