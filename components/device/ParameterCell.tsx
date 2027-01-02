'use client'

import { useRef, useState } from 'react'
import { AlertCircle, Check, Lock, Save, Send, X } from 'lucide-react'
import {
    getEnumLabel,
    isReadable,
    isWritable,
    type EnumParameter,
    type ParameterValue,
    type ProfileParameter,
    type SectionName,
    getVariantResolution,
} from '@core/models'
import { asSingleDigitEnum, formatForInput, formatValue, getNumericRange, getUnit, localize, parseInput, valuesEqual } from '@core/values'
import { useProjectStore } from '@lib/stores'
import { describeError, describeValueIssue } from '@lib/i18n/errors'
import { cn } from '@lib/utils'
import { useTranslation, type Translate } from '@/messages'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { DigitsDialog } from './DigitsDialog'
import { useParameterContext } from './ParameterContext'
import { resolveCell, type CellInputs, type CellView } from './parameter-model'

const SOURCE_STYLE: Record<CellView['source'], string> = {
    edited: 'bg-status-warning/10 ring-1 ring-status-warning/50 font-medium',
    read: '',
    sent: 'text-primary',
    stored: 'text-foreground/80',
    default: 'italic text-muted-foreground',
    error: 'text-destructive',
    empty: 'text-muted-foreground',
}

interface ParameterCellProps extends CellInputs {
    parameter: ProfileParameter
    running: boolean
}

export function ParameterCell({ parameter: p, section, edit, live, sent, error, stored, running }: ParameterCellProps) {
    const { t, locale } = useTranslation()
    const { deviceId, family, connected, writing, write, simulate } = useParameterContext()

    const [digitsOpen, setDigitsOpen] = useState(false)

    const view = resolveCell(p, { section, edit, live, sent, stored, error })
    // Имитация: показание уходит сразу в имитатор; свойства BACnet, кроме presentValue, имитатор берёт из профиля
    const reading = simulate && !isWritable(p) && (family !== 'bacnet' || p.address.bacnet?.property === 'presentValue')
    const editable = isWritable(p) || !!reading
    const commit = (value: ParameterValue) =>
        reading ? simulate(p.key, value) : useProjectStore.getState().commitEdit(deviceId, p, value)
    const cancel = () => useProjectStore.getState().clearEdits(deviceId, [p.key])

    const tooltip = buildTooltip(p, view, editable, running, t, locale)
    const showDeviceValue =
        view.source === 'edited' && view.deviceValue !== undefined && !valuesEqual(p, view.deviceValue, view.value)

    let content: React.ReactNode
    if (p.valueType === 'enum') {
        content = <EnumEditor parameter={p} value={view.value} editable={editable} onCommit={commit} />
    } else if (p.valueType === 'digits' && asSingleDigitEnum(p)) {
        // Описан один разряд — обычный список, без окна разрядов
        content = <EnumEditor parameter={asSingleDigitEnum(p)!} value={view.value} editable={editable} onCommit={commit} />
    } else if (p.valueType === 'digits') {
        content = (
            <>
                <button
                    type="button"
                    disabled={!editable}
                    onClick={() => setDigitsOpen(true)}
                    className="min-w-0 flex-1 truncate rounded px-1 text-left font-mono text-sm enabled:hover:bg-accent/50"
                >
                    <ValueText parameter={p} value={view.value} />
                </button>
                {editable && (
                    <DigitsDialog
                        open={digitsOpen}
                        onOpenChange={setDigitsOpen}
                        parameter={p}
                        value={typeof view.value === 'number' ? view.value : undefined}
                        onApply={commit}
                    />
                )}
            </>
        )
    } else {
        content = <InlineEditor parameter={p} value={view.value} editable={editable} onCommit={commit} />
    }

    return (
        <div className="min-w-0">
            <div
                title={tooltip}
                className={cn('group flex min-h-8 items-center gap-1 rounded px-1', SOURCE_STYLE[view.source])}
            >
                <SourceIcon view={view} />
                {content}
                {p.editMode === 'stop' && editable && running && (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-status-warning" aria-label={t('cell.stopOnly')} />
                )}
                {view.source === 'edited' && (
                    <>
                        <button
                            type="button"
                            onClick={() => void write([p.key])}
                            disabled={!connected || writing}
                            title={t('cell.writeOne')}
                            className="shrink-0 rounded p-0.5 text-status-online hover:bg-status-online/15 disabled:opacity-40"
                        >
                            <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                            type="button"
                            onClick={cancel}
                            title={t('cell.cancelEdit')}
                            className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                            <X className="h-3.5 w-3.5" />
                        </button>
                    </>
                )}
            </div>
            {showDeviceValue && view.deviceValue !== undefined && (
                <div className="truncate px-1 text-[11px] text-muted-foreground">
                    {t('cell.onDevice', { value: formatWithUnit(p, view.deviceValue, locale, t) })}
                </div>
            )}
        </div>
    )
}

// =============================================================================
// ОТОБРАЖЕНИЕ
// =============================================================================

function formatWithUnit(p: ProfileParameter, value: ParameterValue, locale: 'ru' | 'en', t: Translate): string {
    const f = formatValue(p, value, locale)
    const text = f.known ? f.text : t('cell.unknownEnum', { value: f.text })
    const unit = getUnit(p, locale)
    return unit ? `${text} ${unit}` : text
}

function ValueText({ parameter, value }: { parameter: ProfileParameter; value: ParameterValue | undefined }) {
    const { t, locale } = useTranslation()
    if (value === undefined) return <span>{t('common.none')}</span>
    const f = formatValue(parameter, value, locale)
    const unit = getUnit(parameter, locale)
    return (
        <>
            <span className={cn(!f.known && 'text-status-warning')}>
                {f.known ? f.text : t('cell.unknownEnum', { value: f.text })}
            </span>
            {unit && <span className="ml-1 text-xs text-muted-foreground">{unit}</span>}
        </>
    )
}

function SourceIcon({ view }: { view: CellView }) {
    const cls = 'h-3 w-3 shrink-0'
    if (view.source === 'stored') return <Save className={cn(cls, 'text-muted-foreground')} />
    if (view.source === 'sent') return <Send className={cn(cls, 'text-primary')} />
    if (view.source === 'error' || (view.source === 'read' && view.error)) {
        return <AlertCircle className={cn(cls, 'text-status-warning')} />
    }
    return null
}

function buildTooltip(
    p: ProfileParameter,
    view: CellView,
    editable: boolean,
    running: boolean,
    t: Translate,
    locale: 'ru' | 'en'
): string {
    const lines: string[] = []
    const time = (iso: string) => new Date(iso).toLocaleTimeString(locale)

    switch (view.source) {
        case 'edited':
            lines.push(t('cell.edited'))
            break
        case 'read':
            if (view.live) lines.push(t('cell.readAt', { time: time(view.live.at) }))
            if (view.error) lines.push(t('cell.stale', { error: describeError(view.error, t) }))
            break
        case 'sent':
            lines.push(t('cell.sent', { time: '' }).trim())
            break
        case 'stored':
            lines.push(t('cell.stored'))
            break
        case 'default':
            lines.push(t('cell.default'))
            break
        case 'error':
            if (view.error) lines.push(t('cell.error', { error: describeError(view.error, t) }))
            break
        case 'empty':
            lines.push(isReadable(p) ? t('cell.empty') : t('cell.writeOnly'))
            break
    }

    if (!editable) lines.push(t('cell.readOnly'))
    if (p.editMode === 'stop' && editable) lines.push(running ? `🔒 ${t('cell.stopOnly')}` : t('cell.stopOnly'))

    if (p.valueType === 'numeric') {
        const range = getNumericRange(p)
        const finite = (n: number) => Number.isFinite(n) && Math.abs(n) < 1e15
        if (finite(range.min) && finite(range.max)) {
            lines.push(
                t('cell.range', {
                    min: formatValue(p, range.min, locale).text,
                    max: formatValue(p, range.max, locale).text,
                })
            )
        }
        if (p.type.kind === 'int' && (p.scale ?? 1) !== 1) lines.push(t('cell.step', { step: p.scale ?? 1 }))
        // Масштаб по типоразмеру, шагу рампы и т. п.: откуда он взят или почему не подтверждён
        const variant = getVariantResolution(p)
        if (variant?.missing.length) lines.push(t('cell.scaleUnknown', { sources: variant.missing.join(', ') }))
        else if (variant && Object.keys(variant.sources).length > 0) {
            const sources = Object.entries(variant.sources).map(([k, v]) => `${k} = ${v}`).join(', ')
            lines.push(t('cell.scaleBy', { sources }))
        }
    }
    return lines.join('\n')
}

// =============================================================================
// РЕДАКТОР СПИСКА
// =============================================================================

interface EnumEditorProps {
    parameter: EnumParameter
    value: ParameterValue | undefined
    editable: boolean
    onCommit: (value: ParameterValue) => void
}

export function EnumEditor({ parameter, value, editable, onCommit }: EnumEditorProps) {
    const { t, locale } = useTranslation()

    if (!editable) {
        return (
            <span className="min-w-0 flex-1 truncate px-1 text-sm">
                <ValueText parameter={parameter} value={value} />
            </span>
        )
    }

    const current = value === undefined ? '' : String(value)
    const known = typeof value === 'number' && getEnumLabel(parameter, value) !== undefined
    const options = Object.entries(parameter.values).sort((a, b) => Number(a[0]) - Number(b[0]))

    return (
        <Select value={current} onValueChange={(v) => onCommit(Number(v))}>
            <SelectTrigger className="h-7 min-w-0 flex-1 border-none bg-transparent px-1 text-sm shadow-none hover:bg-accent/50 focus:ring-0">
                <SelectValue placeholder={t('common.none')} />
            </SelectTrigger>
            <SelectContent>
                {value !== undefined && !known && (
                    <SelectItem value={current}>{t('cell.unknownEnum', { value: current })}</SelectItem>
                )}
                {options.map(([code, label]) => (
                    <SelectItem key={code} value={code}>
                        {localize(label, locale)}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    )
}

// =============================================================================
// РЕДАКТОР В ЯЧЕЙКЕ (числа, текст, байты)
// =============================================================================

interface InlineEditorProps {
    parameter: ProfileParameter
    value: ParameterValue | undefined
    editable: boolean
    onCommit: (value: ParameterValue) => void
}

export function InlineEditor({ parameter, value, editable, onCommit }: InlineEditorProps) {
    const { t } = useTranslation()
    const [editing, setEditing] = useState(false)
    const [draft, setDraft] = useState('')
    const [issue, setIssue] = useState<string | null>(null)
    // После Enter/Esc браузер присылает blur — повторно не обрабатываем
    const finished = useRef(false)

    function start() {
        if (!editable) return
        finished.current = false
        setDraft(value === undefined ? '' : formatForInput(parameter, value))
        setIssue(null)
        setEditing(true)
    }

    function close() {
        finished.current = true
        setEditing(false)
        setIssue(null)
    }

    /** strict: при ошибке оставить поле открытым (Enter); иначе — закрыть без изменений (blur). */
    function apply(strict: boolean) {
        if (finished.current) return
        const result = parseInput(parameter, draft)
        if (result.ok) {
            onCommit(result.value)
            close()
        } else if (strict) {
            setIssue(describeValueIssue(result.issue, t))
        } else {
            close()
        }
    }

    if (!editing) {
        return (
            <button
                type="button"
                onClick={start}
                disabled={!editable}
                className={cn(
                    'min-w-0 flex-1 truncate rounded px-1 text-left text-sm',
                    parameter.valueType !== 'text' && 'font-mono',
                    editable && 'cursor-text hover:bg-accent/50'
                )}
            >
                <ValueText parameter={parameter} value={value} />
            </button>
        )
    }

    const placeholder =
        parameter.valueType === 'text'
            ? t('cell.textPlaceholder')
            : parameter.valueType === 'bytes'
                ? t('cell.hexPlaceholder')
                : undefined

    return (
        <div className="relative min-w-0 flex-1">
            <input
                autoFocus
                value={draft}
                placeholder={placeholder}
                inputMode={parameter.valueType === 'numeric' ? 'decimal' : undefined}
                onFocus={(e) => e.target.select()}
                onChange={(e) => {
                    setDraft(e.target.value)
                    setIssue(null)
                }}
                onBlur={() => apply(false)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault()
                        apply(true)
                    } else if (e.key === 'Escape') {
                        e.preventDefault()
                        close()
                    }
                }}
                title={t('cell.enter')}
                className={cn(
                    'h-7 w-full rounded border bg-background px-1.5 text-sm outline-none',
                    parameter.valueType !== 'text' && 'font-mono',
                    issue ? 'border-destructive' : 'border-ring'
                )}
            />
            {issue && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1 rounded border border-destructive/40 bg-background px-2 py-1 text-xs text-destructive shadow">
                    {issue}
                </div>
            )}
        </div>
    )
}