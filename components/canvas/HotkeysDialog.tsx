'use client'

import { Fragment } from 'react'
import { Cable, Copy, Move, MousePointer2, Save, SlidersHorizontal, type LucideIcon } from 'lucide-react'
import { cn } from '@lib/utils'
import { useTranslation, type TranslationKey } from '@/messages'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@components/ui/dialog'

/** Действие мышью: значок мыши с нужной кнопкой и подпись («щелчок», «тянуть»). */
interface Gesture {
    mouse: 'left' | 'right' | 'middle' | 'wheel'
    label: TranslationKey
}
/** Клавиша — как написана на клавиатуре; ключ перевода — для слов вроде «Пробел». */
type Cap = string
/** Нажимается вместе: Ctrl + D, Ctrl + щелчок. */
type Combo = (Cap | Gesture)[]

interface Row {
    action: TranslationKey
    /** Варианты — через «или». */
    keys: Combo[]
}

const click = (mouse: Gesture['mouse'] = 'left'): Gesture => ({ mouse, label: 'canvas.keys.m.click' })
const dblclick: Gesture = { mouse: 'left', label: 'canvas.keys.m.dblclick' }
const wheel: Gesture = { mouse: 'wheel', label: 'canvas.keys.m.wheel' }
const drag = (mouse: Gesture['mouse'] = 'left'): Gesture => ({ mouse, label: 'canvas.keys.m.drag' })
const ARROWS = '← ↑ → ↓'

const GROUPS: { title: TranslationKey; icon: LucideIcon; rows: Row[] }[] = [
    {
        title: 'canvas.keys.g.select',
        icon: MousePointer2,
        rows: [
            { action: 'canvas.keys.pick', keys: [[click()]] },
            { action: 'canvas.keys.select', keys: [[drag()]] },
            { action: 'canvas.keys.addSelect', keys: [['Ctrl', click()]] },
            { action: 'canvas.keys.selectAll', keys: [['Ctrl', 'A']] },
            { action: 'canvas.keys.deselect', keys: [['Esc']] },
        ],
    },
    {
        title: 'canvas.keys.g.view',
        icon: Move,
        rows: [
            { action: 'canvas.keys.move', keys: [[drag()]] },
            { action: 'canvas.keys.nudge', keys: [[ARROWS]] },
            { action: 'canvas.keys.nudgeBig', keys: [['Shift', ARROWS]] },
            { action: 'canvas.keys.pan', keys: [[wheel], [drag('middle')], ['canvas.keys.space', drag()]] },
            { action: 'canvas.keys.zoom', keys: [['Ctrl', wheel]] },
        ],
    },
    {
        title: 'canvas.keys.g.wires',
        icon: Cable,
        rows: [
            { action: 'canvas.keys.wire', keys: [[drag()]] },
            { action: 'canvas.keys.wireClick', keys: [[click()]] },
            { action: 'canvas.keys.removeWire', keys: [['Delete']] },
        ],
    },
    {
        title: 'canvas.keys.g.devices',
        icon: SlidersHorizontal,
        rows: [
            { action: 'canvas.keys.configure', keys: [['Enter'], [dblclick]] },
            { action: 'canvas.keys.rename', keys: [['F2']] },
            { action: 'canvas.keys.protocol', keys: [[click()]] },
            { action: 'canvas.keys.menu', keys: [[click('right')]] },
        ],
    },
    {
        title: 'canvas.keys.g.edit',
        icon: Copy,
        rows: [
            { action: 'canvas.keys.copy', keys: [['Ctrl', 'C'], ['Ctrl', 'V']] },
            { action: 'canvas.keys.duplicate', keys: [['Ctrl', 'D']] },
            { action: 'canvas.keys.delete', keys: [['Delete']] },
            { action: 'canvas.keys.undo', keys: [['Ctrl', 'Z'], ['Ctrl', 'Y']] },
        ],
    },
    {
        title: 'canvas.keys.g.project',
        icon: Save,
        rows: [
            { action: 'canvas.keys.save', keys: [['Ctrl', 'S']] },
            { action: 'canvas.keys.search', keys: [['Ctrl', 'F']] },
            { action: 'canvas.keys.commands', keys: [['Ctrl', 'K']] },
            { action: 'canvas.keys.addDevice', keys: [[click('right')]] },
            { action: 'canvas.keys.help', keys: [['F1'], ['?']] },
        ],
    },
]

/** Шпаргалка схемы: карточки по задачам, клавиши — как на клавиатуре, мышь — значком с нужной кнопкой. */
export function HotkeysDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const { t } = useTranslation()

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto sm:max-w-5xl">
                <DialogHeader>
                    <DialogTitle>{t('canvas.keys.title')}</DialogTitle>
                    <DialogDescription>{t('canvas.keys.hint')}</DialogDescription>
                </DialogHeader>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {GROUPS.map(({ title, icon: Icon, rows }) => (
                        <section key={title} className="rounded-lg border bg-card/40 p-3">
                            <h3 className="mb-2 flex items-center gap-2 text-sm font-medium">
                                <Icon className="h-4 w-4 text-primary" />
                                {t(title)}
                            </h3>
                            <div className="space-y-1.5">
                                {rows.map((row) => (
                                    <div key={row.action} className="flex items-center justify-between gap-3">
                                        <span className="text-xs text-muted-foreground">{t(row.action)}</span>
                                        {/* Варианты переносятся целиком: «Пробел + тянуть» не рвётся между строками */}
                                        <span className="flex max-w-[70%] shrink-0 flex-wrap items-center justify-end gap-1">
                                            {row.keys.map((combo, i) => (
                                                <span key={i} className="inline-flex items-center gap-1">
                                                    {i > 0 && <span className="text-2xs text-muted-foreground">{t('canvas.keys.or')}</span>}
                                                    {combo.map((part, j) => (
                                                        <Fragment key={j}>
                                                            {j > 0 && <span className="text-2xs text-muted-foreground">+</span>}
                                                            {typeof part === 'string' ? (
                                                                <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-b-2 bg-muted px-1.5 font-mono text-2xs text-foreground">
                                                                    {part.startsWith('canvas.keys.') ? t(part as TranslationKey) : part}
                                                                </kbd>
                                                            ) : (
                                                                <span className="inline-flex h-6 items-center gap-1 rounded-md border bg-muted/50 px-1.5 text-2xs">
                                                                    <MouseGlyph button={part.mouse} />
                                                                    {t(part.label)}
                                                                </span>
                                                            )}
                                                        </Fragment>
                                                    ))}
                                                </span>
                                            ))}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </section>
                    ))}
                </div>
            </DialogContent>
        </Dialog>
    )
}

/** Мышь с подсвеченной кнопкой или колесом. */
function MouseGlyph({ button }: { button: Gesture['mouse'] }) {
    return (
        <svg viewBox="0 0 12 18" className="h-4 w-3 shrink-0 text-muted-foreground" aria-hidden>
            {button === 'left' && <path d="M6 0.75A5.25 5.25 0 0 0 0.75 6V7H6Z" className="fill-primary" />}
            {button === 'right' && <path d="M6 0.75A5.25 5.25 0 0 1 11.25 6V7H6Z" className="fill-primary" />}
            <rect x="0.75" y="0.75" width="10.5" height="16.5" rx="5.25" fill="none" stroke="currentColor" strokeWidth="1.2" />
            <path d="M0.75 7H11.25M6 0.75V7" stroke="currentColor" strokeWidth="1" />
            <rect
                x="4.9"
                y="2.4"
                width="2.2"
                height="3.4"
                rx="1.1"
                className={cn(button === 'middle' || button === 'wheel' ? 'fill-primary' : 'fill-background')}
                stroke="currentColor"
                strokeWidth="0.8"
            />
        </svg>
    )
}
