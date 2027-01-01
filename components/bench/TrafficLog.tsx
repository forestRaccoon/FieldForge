'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Copy, Eraser, Pause, Play } from 'lucide-react'
import { toast } from 'sonner'
import type { BenchTraffic } from '@core/models'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Tip } from '@components/ui/tip'

const time = (at: number) => {
    const d = new Date(at)
    return `${d.toLocaleTimeString('ru-RU', { hour12: false })}.${String(d.getMilliseconds()).padStart(3, '0')}`
}

/** info — событие сервера (клиент подключился и т. п.): без метки направления. */
const dirLabel = (dir: BenchTraffic['dir']) => (dir === 'info' ? '—' : dir.toUpperCase())

const DIR_STYLE: Record<BenchTraffic['dir'], string> = {
    tx: 'text-primary',
    rx: 'text-status-online',
    err: 'text-status-error',
    info: 'text-muted-foreground',
}

/** Кадры подключения: отправленные (TX), принятые (RX) и ошибки — внизу страницы, новые снизу. */
export function TrafficLog({ lines, emptyText, onClear }: { lines: BenchTraffic[]; emptyText: string; onClear: () => void }) {
    const { t } = useTranslation()
    const [open, setOpen] = useState(true)
    const [paused, setPaused] = useState(false)
    const [frozen, setFrozen] = useState<BenchTraffic[] | null>(null)
    const box = useRef<HTMLDivElement>(null)
    const shown = paused ? (frozen ?? lines) : lines

    useEffect(() => {
        if (!paused && open && box.current) box.current.scrollTop = box.current.scrollHeight
    }, [shown, paused, open])

    const copy = async () => {
        const text = shown.map((l) => `${time(l.at)} ${dirLabel(l.dir).padEnd(3)} ${l.text}`).join('\n')
        try {
            await navigator.clipboard.writeText(text)
            toast.success(t('bench.traffic.copied'))
        } catch (e) {
            toast.error(String(e))
        }
    }

    return (
        <section className="flex shrink-0 flex-col border-t bg-card">
            <div className="flex h-9 items-center gap-1 px-3">
                <h2 className="mr-auto text-xs font-medium">{t('bench.traffic')}</h2>
                {open && (
                    <>
                        <LogAction
                            label={t(paused ? 'bench.traffic.resume' : 'bench.traffic.pause')}
                            onClick={() => {
                                setFrozen(paused ? null : lines)
                                setPaused(!paused)
                            }}
                        >
                            {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                        </LogAction>
                        <LogAction label={t('bench.traffic.copy')} onClick={() => void copy()}>
                            <Copy className="h-3.5 w-3.5" />
                        </LogAction>
                        <LogAction
                            label={t('bench.traffic.clear')}
                            onClick={() => {
                                setFrozen(paused ? [] : null)
                                onClear()
                            }}
                        >
                            <Eraser className="h-3.5 w-3.5" />
                        </LogAction>
                    </>
                )}
                <LogAction label={t(open ? 'bench.traffic.collapse' : 'bench.traffic.expand')} onClick={() => setOpen(!open)}>
                    {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
                </LogAction>
            </div>
            {open && (
                <div ref={box} className="h-44 overflow-auto border-t bg-background px-3 py-1.5 font-mono text-2xs leading-5" aria-live="off">
                    {shown.length === 0 ? (
                        <p className="font-sans text-muted-foreground">{emptyText}</p>
                    ) : (
                        shown.map((l) => (
                            <div key={l.id} className="flex gap-3 whitespace-pre">
                                <span className="text-muted-foreground">{time(l.at)}</span>
                                <span className={cn('w-6 shrink-0 font-semibold', DIR_STYLE[l.dir])}>{dirLabel(l.dir)}</span>
                                <span className={cn('whitespace-pre-wrap break-all', l.dir === 'err' && 'text-status-error', l.dir === 'info' && 'font-sans text-muted-foreground')}>{l.text}</span>
                            </div>
                        ))
                    )}
                </div>
            )}
        </section>
    )
}

function LogAction({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
    return (
        <Button variant="ghost" size="icon" aria-label={label} onClick={onClick} className="group/tip relative h-7 w-7 text-muted-foreground">
            {children}
            <Tip label={label} />
        </Button>
    )
}
