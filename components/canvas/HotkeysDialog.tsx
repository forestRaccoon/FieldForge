'use client'

import { useTranslation, type TranslationKey } from '@/messages'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@components/ui/dialog'

/** Сочетание — как его пишут на клавиатуре; мышь — словами из перевода. */
const GROUPS: { title: TranslationKey; rows: [keys: string | TranslationKey, action: TranslationKey][] }[] = [
    {
        title: 'canvas.keys.mouse',
        rows: [
            ['canvas.keys.k.drag', 'canvas.keys.move'],
            ['canvas.keys.k.frame', 'canvas.keys.select'],
            ['canvas.keys.k.ctrlClick', 'canvas.keys.addSelect'],
            ['canvas.keys.k.pan', 'canvas.keys.pan'],
            ['canvas.keys.k.wheel', 'canvas.keys.zoom'],
            ['canvas.keys.k.port', 'canvas.keys.wire'],
            ['canvas.keys.k.right', 'canvas.keys.menu'],
        ],
    },
    {
        title: 'canvas.keys.keyboard',
        rows: [
            ['Enter', 'canvas.keys.configure'],
            ['F2', 'canvas.keys.rename'],
            ['Ctrl + A', 'canvas.keys.selectAll'],
            ['Esc', 'canvas.keys.deselect'],
            ['Ctrl + C / Ctrl + V', 'canvas.keys.copy'],
            ['Ctrl + D', 'canvas.keys.duplicate'],
            ['← ↑ → ↓', 'canvas.keys.nudge'],
            ['Shift + ← ↑ → ↓', 'canvas.keys.nudgeBig'],
            ['Delete', 'canvas.keys.delete'],
            ['Ctrl + Z / Ctrl + Y', 'canvas.keys.undo'],
            ['Ctrl + S', 'canvas.keys.save'],
            ['Ctrl + F', 'canvas.keys.search'],
            ['F1 / ?', 'canvas.keys.help'],
        ],
    },
]

export function HotkeysDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const { t } = useTranslation()
    const label = (k: string) => (k.startsWith('canvas.keys.') ? t(k as TranslationKey) : k)

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-lg">
                <DialogHeader>
                    <DialogTitle>{t('canvas.keys.title')}</DialogTitle>
                    <DialogDescription>{t('canvas.keys.hint')}</DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                    {GROUPS.map((g) => (
                        <div key={g.title}>
                            <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">{t(g.title)}</div>
                            <div className="divide-y divide-border/50 rounded-md border">
                                {g.rows.map(([keys, action]) => (
                                    <div key={action} className="flex items-center justify-between gap-4 px-3 py-1.5 text-sm">
                                        <span>{t(action)}</span>
                                        <kbd className="shrink-0 rounded border bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                                            {label(keys)}
                                        </kbd>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            </DialogContent>
        </Dialog>
    )
}
