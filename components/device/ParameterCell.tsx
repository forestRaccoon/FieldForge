'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
import type { ProfileParameter } from '@core/models'
import { useProjectStore } from '@lib/stores'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@components/ui/select'
import { cn } from '@lib/utils'
import { DigitsEditor } from './DigitsEditor'

// =============================================================================
// ТИПЫ
// =============================================================================

interface ParameterCellProps {
    deviceId: string
    parameter: ProfileParameter
    readValue: number | undefined
    editedValue: number | undefined
}

// =============================================================================
// ОТОБРАЖЕНИЕ ЗНАЧЕНИЯ
// =============================================================================

function formatValue(value: number, parameter: ProfileParameter): string {
    if (parameter.valueType === 'enum') {
        const entry = parameter.values[String(value)]
        return entry ? entry.ru : String(value)
    }

    if (parameter.valueType === 'digits') {
        return String(value)
    }

    const scale = parameter.scale ?? 1
    if (scale < 1) {
        const decimals = Math.max(0, Math.ceil(-Math.log10(scale)))
        return value.toFixed(decimals)
    }
    return String(value)
}

function getUnitText(parameter: ProfileParameter): string | null {
    if (parameter.valueType === 'numeric' && parameter.unit) {
        return parameter.unit.ru
    }
    return null
}

// =============================================================================
// ВАЛИДАЦИЯ
// =============================================================================

function validateNumeric(
    value: number,
    parameter: ProfileParameter
): string | null {
    if (parameter.valueType !== 'numeric') return null

    if (value < parameter.min) {
        return `Минимум: ${parameter.min}`
    }
    if (value > parameter.max) {
        return `Максимум: ${parameter.max}`
    }
    return null
}

// =============================================================================
// ЯЧЕЙКА
// =============================================================================

export function ParameterCell({
                                  deviceId,
                                  parameter,
                                  readValue,
                                  editedValue,
                              }: ParameterCellProps) {
    const setEditedValue = useProjectStore((s) => s.setEditedValue)
    const clearEditedValue = useProjectStore((s) => s.clearEditedValue)

    const isReadOnly = parameter.access === 'r'
    const hasEdited = editedValue !== undefined
    const hasRead = readValue !== undefined

    const displayValue = hasEdited ? editedValue : hasRead ? readValue : parameter.default

    const state: 'edited' | 'read' | 'default' = hasEdited
        ? 'edited'
        : hasRead
            ? 'read'
            : 'default'

    const [editing, setEditing] = useState(false)
    const [draft, setDraft] = useState('')
    const [validationError, setValidationError] = useState<string | null>(null)
    const inputRef = useRef<HTMLInputElement>(null)
    const [digitsEditorOpen, setDigitsEditorOpen] = useState(false)
    useEffect(() => {
        if (editing && inputRef.current) {
            inputRef.current.focus()
            inputRef.current.select()
        }
    }, [editing])

    // ===========================================================================
    // РЕДАКТИРОВАНИЕ: DIGITS
    // ===========================================================================

    if (parameter.valueType === 'digits') {
        return (
            <>
                <div
                    className={cn(
                        'group flex items-center justify-between gap-2 px-2 py-1 rounded',
                        !isReadOnly && 'cursor-pointer hover:bg-accent/50',
                        state === 'edited' && 'bg-status-warning/10 font-medium',
                        state === 'default' && 'text-muted-foreground italic'
                    )}
                    onClick={() => !isReadOnly && setDigitsEditorOpen(true)}
                    title={state === 'default' ? 'Значение по умолчанию' : undefined}
                >
        <span className="font-mono text-sm truncate">
          {String(displayValue)}
        </span>

                    {state === 'edited' && (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation()
                                clearEditedValue(deviceId, parameter.key)
                            }}
                            className="opacity-0 group-hover:opacity-100 text-xs text-muted-foreground hover:text-foreground shrink-0"
                            title="Отменить изменение"
                        >
                            ×
                        </button>
                    )}
                </div>

                <DigitsEditor
                    open={digitsEditorOpen}
                    onOpenChange={setDigitsEditorOpen}
                    deviceId={deviceId}
                    parameter={parameter}
                    currentValue={displayValue}
                />
            </>
        )
    }
    // ===========================================================================
    // РЕДАКТИРОВАНИЕ: ENUM
    // ===========================================================================

    if (parameter.valueType === 'enum') {
        const isEnumReadOnly = isReadOnly
        const currentValue = String(displayValue)

        return (
            <div
                className={cn(
                    'flex items-center justify-between gap-2',
                    state === 'edited' && 'bg-status-warning/10 rounded'
                )}
            >
                <Select
                    value={currentValue}
                    disabled={isEnumReadOnly}
                    onValueChange={(v) => {
                        const parsed = parseInt(v, 10)
                        if (parsed === readValue || (readValue === undefined && parsed === parameter.default)) {
                            // вернулись к исходному — снять правку
                            clearEditedValue(deviceId, parameter.key)
                        } else {
                            setEditedValue(deviceId, parameter.key, parsed)
                        }
                    }}
                >
                    <SelectTrigger className="h-7 text-xs border-none bg-transparent hover:bg-accent/50 focus:ring-0 px-2">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {Object.entries(parameter.values).map(([code, label]) => (
                            <SelectItem key={code} value={code}>
                                {label.ru}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>

                {state === 'edited' && (
                    <button
                        type="button"
                        onClick={() => clearEditedValue(deviceId, parameter.key)}
                        className="text-xs text-muted-foreground hover:text-foreground shrink-0 px-1"
                        title="Отменить изменение"
                    >
                        <X className="h-3 w-3" />
                    </button>
                )}
            </div>
        )
    }

    // ===========================================================================
    // РЕДАКТИРОВАНИЕ: ЧИСЛО
    // ===========================================================================

    function startEdit() {
        if (isReadOnly) return
        setDraft(String(displayValue))
        setValidationError(null)
        setEditing(true)
    }

    function commit() {
        const parsed = parseFloat(draft.replace(',', '.'))
        if (isNaN(parsed)) {
            setEditing(false)
            setValidationError(null)
            return
        }

        const error = validateNumeric(parsed, parameter)
        if (error) {
            setValidationError(error)
            return // не закрываем — пусть поправит
        }

        if (parsed === readValue) {
            // вернулись к прочитанному — снять правку
            clearEditedValue(deviceId, parameter.key)
        } else {
            setEditedValue(deviceId, parameter.key, parsed)
        }

        setEditing(false)
        setValidationError(null)
    }

    function cancel() {
        setEditing(false)
        setValidationError(null)
    }

    function handleKeyDown(e: React.KeyboardEvent) {
        if (e.key === 'Enter') {
            e.preventDefault()
            commit()
        } else if (e.key === 'Escape') {
            e.preventDefault()
            cancel()
        }
    }

    // ===========================================================================
    // РЕЖИМ РЕДАКТИРОВАНИЯ
    // ===========================================================================

    if (editing) {
        return (
            <div className="relative">
                <div className="flex items-center gap-1">
                    <input
                        ref={inputRef}
                        value={draft}
                        onChange={(e) => {
                            setDraft(e.target.value)
                            setValidationError(null)
                        }}
                        onKeyDown={handleKeyDown}
                        className={cn(
                            'flex-1 w-full px-2 py-1 text-sm font-mono bg-background border rounded',
                            validationError ? 'border-destructive' : 'border-ring'
                        )}
                    />
                    <button
                        type="button"
                        onClick={commit}
                        className="text-status-online hover:bg-status-online/10 rounded p-0.5"
                        title="Применить"
                    >
                        <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={cancel}
                        className="text-muted-foreground hover:bg-accent rounded p-0.5"
                        title="Отменить"
                    >
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
                {validationError && (
                    <div className="absolute left-0 right-0 top-full mt-1 text-xs text-destructive bg-destructive/10 border border-destructive/30 rounded px-2 py-1 z-10">
                        {validationError}
                    </div>
                )}
            </div>
        )
    }

    // ===========================================================================
    // ОТОБРАЖЕНИЕ
    // ===========================================================================

    const unit = getUnitText(parameter)

    return (
        <div
            className={cn(
                'group flex items-center justify-between gap-2 px-2 py-1 rounded',
                !isReadOnly && 'cursor-text hover:bg-accent/50',
                state === 'edited' && 'bg-status-warning/10 font-medium',
                state === 'default' && 'text-muted-foreground italic'
            )}
            onClick={startEdit}
            title={
                state === 'default'
                    ? `Значение по умолчанию: ${formatValue(parameter.default, parameter)}`
                    : undefined
            }
        >
      <span className="font-mono text-sm truncate">
        {formatValue(displayValue, parameter)}
          {unit && (
              <span className="text-muted-foreground ml-1 text-xs">{unit}</span>
          )}
      </span>

            {state === 'edited' && (
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation()
                        clearEditedValue(deviceId, parameter.key)
                    }}
                    className="opacity-0 group-hover:opacity-100 text-xs text-muted-foreground hover:text-foreground shrink-0"
                    title="Отменить изменение"
                >
                    <X className="h-3 w-3" />
                </button>
            )}
        </div>
    )
}