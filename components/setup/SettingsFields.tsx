'use client'

import { useTranslation } from '@/messages'
import { cn } from '@lib/utils'
import { FormField } from './FormField'
import { NumberInput } from './NumberInput'
import type { FormErrors, SettingSpec, SettingsDraft } from './environment-form'

interface SettingsFieldsProps {
    specs: SettingSpec[]
    values: SettingsDraft
    /** "protocol" или "scan": по нему ищутся ошибки полей. */
    prefix: 'protocol' | 'scan'
    errors: FormErrors
    onChange: (key: string, value: unknown) => void
}

/** Сетка числовых настроек по описанию полей. */
export function SettingsFields({ specs, values, prefix, errors, onChange }: SettingsFieldsProps) {
    const { t } = useTranslation()

    return (
        <div className="grid grid-cols-2 gap-x-3 gap-y-4">
            {specs.map((spec) => {
                const id = `${prefix}-${spec.key}`
                const error = errors[`${prefix}.${spec.key}`]
                const label = spec.unit ? `${t(spec.label)}, ${t(spec.unit)}` : t(spec.label)
                const hint = spec.hint ? t(spec.hint) : undefined

                if (spec.kind === 'bool') {
                    return (
                        <label key={spec.key} className="col-span-2 flex cursor-pointer items-center gap-2 text-sm">
                            <input
                                type="checkbox"
                                className="h-4 w-4"
                                checked={values[spec.key] === true}
                                onChange={(e) => onChange(spec.key, e.target.checked)}
                            />
                            {label}
                        </label>
                    )
                }

                if (spec.kind === 'range') {
                    const pair = Array.isArray(values[spec.key]) ? (values[spec.key] as number[]) : [Number.NaN, Number.NaN]
                    return (
                        <FormField key={spec.key} label={label} error={error} hint={hint} className="col-span-2">
                            <div className="flex items-center gap-2">
                                <NumberInput
                                    id={id}
                                    value={pair[0]}
                                    invalid={Boolean(error)}
                                    onChange={(v) => onChange(spec.key, [v, pair[1]])}
                                    className="w-28"
                                />
                                <span className="text-muted-foreground">—</span>
                                <NumberInput
                                    value={pair[1]}
                                    invalid={Boolean(error)}
                                    onChange={(v) => onChange(spec.key, [pair[0], v])}
                                    className="w-28"
                                />
                                {spec.min !== undefined && spec.max !== undefined && (
                                    <span className="text-xs text-muted-foreground">
                                        ({spec.min}…{spec.max})
                                    </span>
                                )}
                            </div>
                        </FormField>
                    )
                }

                return (
                    <FormField
                        key={spec.key}
                        label={label}
                        htmlFor={id}
                        error={error}
                        hint={hint}
                        className={cn(hint && 'col-span-2 sm:col-span-1')}
                    >
                        <NumberInput
                            id={id}
                            value={typeof values[spec.key] === 'number' ? (values[spec.key] as number) : Number.NaN}
                            invalid={Boolean(error)}
                            onChange={(v) => onChange(spec.key, v)}
                        />
                    </FormField>
                )
            })}
        </div>
    )
}