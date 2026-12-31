'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { cn } from '@lib/utils'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@components/ui/dialog'

export interface PaletteItem {
    id: string
    label: string
    /** Вторая строка: производитель, адрес. */
    detail?: string
    group?: string
    icon?: React.ComponentType<{ className?: string }>
    /** Цветная метка (протокол линии). */
    color?: string
    /** Дополнительные слова для поиска. */
    keywords?: string
}

interface PaletteProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    title: string
    placeholder: string
    empty: string
    /** Подсказка по клавишам внизу. */
    keys: string
    items: PaletteItem[]
    onPick: (id: string) => void
}

/** Поиск с выбором стрелками: добавить устройство из каталога, найти устройство на схеме. */
export function Palette({ open, onOpenChange, title, placeholder, empty, keys, items, onPick }: PaletteProps) {
    const [query, setQuery] = useState('')
    const [active, setActive] = useState(0)
    const listRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        if (open) setQuery('')
    }, [open])

    const shown = useMemo(() => {
        const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
        if (words.length === 0) return items
        return items.filter((it) => {
            const text = `${it.label} ${it.detail ?? ''} ${it.group ?? ''} ${it.keywords ?? ''}`.toLowerCase()
            return words.every((w) => text.includes(w))
        })
    }, [items, query])

    useEffect(() => setActive(0), [query, items])

    useEffect(() => {
        listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
    }, [active])

    function pick(index: number) {
        const item = shown[index]
        if (!item) return
        onOpenChange(false)
        onPick(item.id)
    }

    function onKeyDown(e: React.KeyboardEvent) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            const step = e.key === 'ArrowDown' ? 1 : -1
            setActive((i) => (shown.length === 0 ? 0 : (i + step + shown.length) % shown.length))
        } else if (e.key === 'Enter') {
            e.preventDefault()
            pick(active)
        }
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="top-[18%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl">
                <DialogTitle className="sr-only">{title}</DialogTitle>
                <DialogDescription className="sr-only">{keys}</DialogDescription>
                <div className="flex items-center gap-2 border-b px-3">
                    <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <input
                        autoFocus
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={onKeyDown}
                        placeholder={placeholder}
                        aria-label={title}
                        role="combobox"
                        aria-expanded
                        aria-controls="palette-list"
                        aria-activedescendant={shown[active] ? `palette-${active}` : undefined}
                        className="h-11 min-w-0 flex-1 bg-transparent pr-8 text-sm outline-none placeholder:text-muted-foreground"
                    />
                </div>
                <div ref={listRef} id="palette-list" role="listbox" aria-label={title} className="max-h-[min(420px,55vh)] overflow-y-auto p-1">
                    {shown.length === 0 && <div className="px-3 py-6 text-center text-sm text-muted-foreground">{empty}</div>}
                    {shown.map((it, i) => (
                        <div key={it.id}>
                            {it.group && it.group !== shown[i - 1]?.group && (
                                <div className="px-2 pb-1 pt-2.5 text-xs text-muted-foreground">{it.group}</div>
                            )}
                            <div
                                id={`palette-${i}`}
                                data-index={i}
                                role="option"
                                aria-selected={i === active}
                                onMouseMove={() => i !== active && setActive(i)}
                                onClick={() => pick(i)}
                                className={cn(
                                    'flex cursor-pointer items-center gap-2.5 rounded-[4px] px-2 py-1.5 text-sm',
                                    i === active && 'bg-accent'
                                )}
                            >
                                {it.color ? (
                                    <span className="mx-[3px] h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: it.color }} />
                                ) : it.icon ? (
                                    <it.icon className="h-5 w-4 shrink-0 text-muted-foreground" />
                                ) : (
                                    <span className="w-4 shrink-0" />
                                )}
                                <span className="min-w-0 flex-1 truncate">{it.label}</span>
                                {it.detail && <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{it.detail}</span>}
                            </div>
                        </div>
                    ))}
                </div>
                <div className="border-t px-3 py-1.5 text-2xs text-muted-foreground">{keys}</div>
            </DialogContent>
        </Dialog>
    )
}
