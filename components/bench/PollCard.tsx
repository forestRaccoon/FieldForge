'use client'

import { useEffect, useRef, useState } from 'react'
import { Pause, Play, Trash2 } from 'lucide-react'
import {
    BENCH_FORMAT_WORDS,
    BENCH_FORMATS,
    MODBUS_MAX_READ_BITS,
    MODBUS_MAX_READ_REGISTERS,
    isBitArea,
    isReadOnlyArea,
    type BenchPoll,
    type BenchPollState,
    type ByteOrder,
} from '@core/models'
import { useErrorMessage } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Checkbox } from '@components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Tip } from '@components/ui/tip'
import { benchCells, parseCellInput } from './format'

const BYTE_ORDERS: Array<{ id: string; order: ByteOrder }> = [
    { id: 'ABCD', order: { swapBytes: false, swapWords: false } },
    { id: 'CDAB', order: { swapBytes: false, swapWords: true } },
    { id: 'BADC', order: { swapBytes: true, swapWords: false } },
    { id: 'DCBA', order: { swapBytes: true, swapWords: true } },
]
/** Функции чтения по номеру: 01–04. */
const AREAS = ['coil', 'discrete', 'holding', 'input'] as const

const orderId = (o: ByteOrder) => BYTE_ORDERS.find((b) => b.order.swapBytes === o.swapBytes && b.order.swapWords === o.swapWords)!.id

interface PollCardProps {
    poll: BenchPoll
    state: BenchPollState | undefined
    connected: boolean
    /** Таблица сервера: значения свои — пишутся в любой области и без связи; периода, паузы и итога запроса нет. */
    server?: boolean
    onChange: (next: BenchPoll) => void
    onRemove: () => void
    /** Слова (или бит катушки) в адрес; ошибку показывает вызывающий. */
    onWrite: (address: number, values: number[]) => Promise<void>
}

/** Опрос: что читать (строка полей), прочитанное (сетка ячеек, запись по щелчку) и итог последнего запроса. */
export function PollCard({ poll, state, connected, server = false, onChange, onRemove, onWrite }: PollCardProps) {
    const { t } = useTranslation()
    const describeError = useErrorMessage()
    const bits = isBitArea(poll.area)
    const writable = server || (connected && !isReadOnlyArea(poll.area))
    const cells = benchCells(poll, state?.values ?? null)
    const stale = state?.error != null

    const set = (patch: Partial<BenchPoll>) => onChange({ ...poll, ...patch })

    return (
        <section className="rounded-lg border bg-card">
            <div className="flex flex-wrap items-end gap-2 border-b px-3 py-2">
                <NumberField label={t('bench.poll.unit')} hint={t('bench.poll.unitHint')} value={poll.unit} min={0} max={255} width="w-12" onCommit={(unit) => set({ unit })} />
                <Field label={t('bench.poll.function')}>
                    <Select
                        value={poll.area}
                        onValueChange={(v) => {
                            const area = v as BenchPoll['area']
                            const max = isBitArea(area) ? MODBUS_MAX_READ_BITS : MODBUS_MAX_READ_REGISTERS
                            set({ area, count: Math.min(poll.count, max) })
                        }}
                    >
                        <SelectTrigger className="h-7 w-48 text-xs">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {AREAS.map((a) => (
                                <SelectItem key={a} value={a}>
                                    {t(`bench.area.${a}`)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Field>
                <NumberField label={t('bench.poll.start')} value={poll.start} min={0} max={65535} width="w-20" onCommit={(start) => set({ start })} />
                <NumberField
                    label={t('bench.poll.count')}
                    value={poll.count}
                    min={1}
                    max={Math.min(bits ? MODBUS_MAX_READ_BITS : MODBUS_MAX_READ_REGISTERS, 65536 - poll.start)}
                    width="w-16"
                    onCommit={(count) => set({ count })}
                />
                {!server && (
                    <NumberField label={t('bench.poll.interval')} value={poll.intervalMs} min={100} max={3_600_000} width="w-20" onCommit={(intervalMs) => set({ intervalMs })} />
                )}
                {!bits && (
                    <Field label={t('bench.poll.format')}>
                        <Select value={poll.format} onValueChange={(v) => set({ format: v as BenchPoll['format'] })}>
                            <SelectTrigger className="h-7 w-32 text-xs">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {BENCH_FORMATS.map((f) => (
                                    <SelectItem key={f} value={f}>
                                        {t(`bench.format.${f}`)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </Field>
                )}
                {!bits && BENCH_FORMAT_WORDS[poll.format] > 1 && (
                    <Field label={t('bench.poll.byteOrder')}>
                        <Select value={orderId(poll.byteOrder)} onValueChange={(v) => set({ byteOrder: BYTE_ORDERS.find((b) => b.id === v)!.order })}>
                            <SelectTrigger className="h-7 w-[4.75rem] font-mono text-xs">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {BYTE_ORDERS.map((b) => (
                                    <SelectItem key={b.id} value={b.id} className="font-mono">
                                        {b.id}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </Field>
                )}
                {!server && poll.area === 'holding' && (
                    <label className="group/tip relative mb-1.5 flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                        <Checkbox checked={poll.writeMultiple} onChange={(e) => set({ writeMultiple: e.target.checked })} />
                        {t('bench.poll.fc16')}
                        <Tip label={t('bench.poll.fc16Hint')} />
                    </label>
                )}
                <div className="ml-auto flex items-center gap-1 self-center">
                    {!server && (
                        <IconAction label={t(poll.enabled ? 'bench.poll.pause' : 'bench.poll.resume')} onClick={() => set({ enabled: !poll.enabled })}>
                            {poll.enabled ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                        </IconAction>
                    )}
                    <IconAction label={t(server ? 'bench.table.remove' : 'bench.poll.remove')} onClick={onRemove}>
                        <Trash2 className="h-4 w-4" />
                    </IconAction>
                </div>
            </div>

            <div
                className={cn(
                    'grid gap-px bg-border/60 p-px font-mono text-xs',
                    bits ? 'grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))]',
                    !server && (stale || !connected) && 'opacity-60'
                )}
            >
                {cells.map((cell) => (
                    <Cell
                        key={cell.address}
                        address={cell.address}
                        text={cell.text}
                        writable={writable && cell.words === BENCH_FORMAT_WORDS[bits ? 'u16' : poll.format]}
                        parse={(text) => parseCellInput(text, poll)}
                        invalidText={bits ? t('bench.cell.coilHint') : t('bench.cell.invalid', { format: t(`bench.format.${poll.format}`) })}
                        writeLabel={t('bench.cell.write', { address: cell.address })}
                        onWrite={(values) => onWrite(cell.address, values)}
                    />
                ))}
            </div>

            {!server && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 text-xs text-muted-foreground">
                    {!poll.enabled ? (
                        <span>{t('bench.poll.paused')}</span>
                    ) : !connected ? (
                        <span>{t('bench.poll.waiting')}</span>
                    ) : state?.error ? (
                        <span className="text-status-error">{describeError(state.error)}</span>
                    ) : state?.ms != null ? (
                        <span>{t('bench.poll.ms', { ms: state.ms })}</span>
                    ) : null}
                    {state && (
                        <span className="ml-auto tabular-nums">{t('bench.poll.stats', { tx: state.tx, err: state.err })}</span>
                    )}
                </div>
            )}
        </section>
    )
}

// =============================================================================
// ЯЧЕЙКА
// =============================================================================

interface CellProps {
    address: number
    text: string
    writable: boolean
    parse: (text: string) => number[] | null
    invalidText: string
    writeLabel: string
    onWrite: (values: number[]) => Promise<void>
}

/** Адрес и значение; записываемая — щелчок открывает поле, Enter пишет, Esc отменяет. */
function Cell({ address, text, writable, parse, invalidText, writeLabel, onWrite }: CellProps) {
    const [draft, setDraft] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const invalid = draft !== null && draft.trim() !== '' && parse(draft) === null

    const submit = async () => {
        const values = draft === null ? null : parse(draft)
        if (!values) return
        setBusy(true)
        try {
            await onWrite(values)
            setDraft(null)
        } catch {
            // ошибку показал onWrite; поле остаётся открытым — можно поправить и повторить
        } finally {
            setBusy(false)
        }
    }

    const label = <span className="w-12 shrink-0 text-muted-foreground">{address}</span>

    if (draft !== null) {
        return (
            <div className="flex items-center gap-2 bg-card px-2 py-1">
                {label}
                <input
                    autoFocus
                    aria-label={writeLabel}
                    title={invalid ? invalidText : writeLabel}
                    value={draft}
                    disabled={busy}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => !busy && setDraft(null)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') void submit()
                        if (e.key === 'Escape') setDraft(null)
                    }}
                    className={cn(
                        'min-w-0 flex-1 rounded border bg-background px-1 text-right outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                        invalid ? 'border-status-error' : 'border-primary'
                    )}
                />
            </div>
        )
    }

    if (!writable) {
        return (
            <div className="flex items-center gap-2 bg-card px-2 py-1">
                {label}
                <span className="min-w-0 flex-1 truncate text-right">{text}</span>
            </div>
        )
    }

    return (
        <button
            type="button"
            aria-label={`${writeLabel}: ${text}`}
            onClick={() => setDraft(text === '—' ? '' : text)}
            className="flex items-center gap-2 bg-card px-2 py-1 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
        >
            {label}
            <span className="min-w-0 flex-1 truncate text-right">{text}</span>
        </button>
    )
}

// =============================================================================
// ПОЛЯ СТРОКИ ОПРОСА
// =============================================================================

function Field({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex flex-col gap-0.5">
            <span className="text-2xs text-muted-foreground">{label}</span>
            {children}
        </div>
    )
}

interface NumberFieldProps {
    label: string
    hint?: string
    value: number
    min: number
    max: number
    width: string
    onCommit: (value: number) => void
}

/** Целое в [min, max]: применяется по Enter или уходу с поля; неверное и Esc — прежнее значение. */
export function NumberField({ label, hint, value, min, max, width, onCommit }: NumberFieldProps) {
    const [text, setText] = useState(String(value))
    const editing = useRef(false)
    const cancelled = useRef(false)
    useEffect(() => {
        if (!editing.current) setText(String(value))
    }, [value])

    const finish = (current: string) => {
        editing.current = false
        const n = Number(current)
        if (!cancelled.current && current.trim() !== '' && Number.isInteger(n) && n >= min && n <= max) {
            if (n !== value) onCommit(n)
        } else setText(String(value))
        cancelled.current = false
    }

    return (
        <Field label={label}>
            <input
                inputMode="numeric"
                aria-label={hint ?? label}
                title={hint}
                value={text}
                onFocus={() => (editing.current = true)}
                onChange={(e) => setText(e.target.value)}
                onBlur={(e) => finish(e.currentTarget.value)}
                onKeyDown={(e) => {
                    if (e.key === 'Escape') cancelled.current = true
                    if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
                }}
                className={cn(
                    'h-7 rounded-md border border-input bg-card px-2 text-right font-mono text-xs tabular-nums hover:border-muted-foreground/50 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25',
                    width
                )}
            />
        </Field>
    )
}

export function IconAction({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
    return (
        <Button variant="ghost" size="icon" aria-label={label} onClick={onClick} className="group/tip relative h-7 w-7 text-muted-foreground">
            {children}
            <Tip label={label} />
        </Button>
    )
}
