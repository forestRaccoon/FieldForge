'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { AlertTriangle, Check, ChevronLeft, ChevronRight, ListChecks, Loader2, Rocket, Upload } from 'lucide-react'
import {
    COMMISSIONING_STEPS,
    SECTION_NAMES,
    getDiagramKeys,
    getFieldKey,
    getParameterDefault,
    getProtocolFamily,
    getVariantResolution,
    getVariantSourceKeys,
    hasFamilyAddress,
    isConnectionParameter,
    isReadable,
    matchesCondition,
    parseDeviceAddress,
    type CommissioningDiagram,
    type CommissioningPreset,
    type CommissioningRole,
    type CommissioningStep,
    type ParameterValue,
    type ProfileParameter,
    type SectionName,
    type VariantCondition,
} from '@core/models'
import {
    checkMotorData,
    formatValue,
    getUnit,
    localize,
    localizeOptional,
    powerToKw,
    valuesEqual,
    type CommissioningWarning,
    type MotorData,
} from '@core/values'
import {
    findDevice,
    useDevice,
    useDeviceConnected,
    useDeviceEnvironment,
    useDeviceProfile,
    useDeviceProtocol,
    useProjectStore,
} from '@lib/stores'
import { useDeviceActions } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation, type Translate } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@components/ui/dialog'
import { ParameterCell } from '@components/device/ParameterCell'
import { ParameterContextProvider, type ParameterContextValue } from '@components/device/ParameterContext'
import { cellState, type DeviceCells } from '@components/device/parameter-model'
import { SaveTemplateDialog } from '@components/project/SaveTemplateDialog'
import { StepDiagrams, type DiagramEnv } from './diagrams'

interface CommissioningDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    deviceId: string
}

interface Field {
    parameter: ProfileParameter
    section: SectionName
}

/** Что будет с полем при записи: введено, значение по умолчанию (пропущено) или останется как есть. */
type PlanKind = 'edited' | 'default' | 'same' | 'keep'

interface PlanRow {
    step: CommissioningStep
    field: Field
    kind: PlanKind
    value: ParameterValue | undefined
    current: ParameterValue | undefined
    /** Почему поле не меняется: параметр связи, нет значения по умолчанию, зависит от модели. */
    reason?: 'connection' | 'noDefault' | 'variant'
}

const SUMMARY = -1
const NO_DIAGRAMS: CommissioningDiagram[] = []
const fieldId = (key: string) => `cm-field-${key}`

/** Условия показа: значение источника ещё не известно — поле показывается (лучше лишнее, чем пропущенное). */
function shown(when: Record<string, VariantCondition> | undefined, valueOf: (key: string) => number | undefined): boolean {
    if (!when) return true
    return Object.entries(when).every(([key, condition]) => {
        const value = valueOf(key)
        return value === undefined || matchesCondition(value, condition)
    })
}

/**
 * Мастер быстрого запуска: шаги из профиля (commissioning), поля — обычные ячейки параметров, правки — общие
 * с таблицей. В конце — сводка: введённое записывается, пропущенное — значением по умолчанию (можно снять
 * отметку), параметры связи без правки не трогаются.
 */
export function CommissioningDialog({ open, onOpenChange, deviceId }: CommissioningDialogProps) {
    const { t, locale } = useTranslation()
    const device = useDevice(deviceId)
    const profile = useDeviceProfile(deviceId)
    const protocol = useDeviceProtocol(deviceId)
    const connected = useDeviceConnected(deviceId)
    const environment = useDeviceEnvironment(deviceId)
    const actions = useDeviceActions(deviceId)
    const family = protocol ? getProtocolFamily(protocol) : null
    const cells: DeviceCells = useProjectStore(
        useShallow((s) => ({
            edits: s.edits[deviceId],
            values: s.values[deviceId],
            sent: s.sent[deviceId],
            errors: s.valueErrors[deviceId],
            stored: findDevice(s.project, deviceId)?.values,
            running: s.devices[deviceId]?.run === 'running',
        }))
    )
    const [index, setIndex] = useState(0)
    const [visited, setVisited] = useState<Set<number>>(new Set([0]))
    // Пропущенное поле получает значение по умолчанию только по отметке в итоге: иначе запись мастера
    // возвращает к заводским и то, что на приводе уже настроено (источник команд, рампы, входы)
    const [pickedDefaults, setPickedDefaults] = useState<Set<string>>(new Set())
    const [written, setWritten] = useState(false)
    const [templateOpen, setTemplateOpen] = useState(false)

    const commissioning = profile?.commissioning
    const byKey = useMemo(() => {
        const map = new Map<string, Field>()
        if (!profile) return map
        for (const section of SECTION_NAMES) for (const parameter of profile[section].parameters) map.set(parameter.key, { parameter, section })
        return map
    }, [profile])

    /** Число для условий и проверок: правка, прочитанное, сохранённое в проекте. */
    const valueOf = (key: string): number | undefined => {
        const v = cells.edits?.[key] ?? cells.values?.[key]?.value ?? cells.stored?.[key]
        return typeof v === 'number' ? v : undefined
    }

    const steps = useMemo(
        () =>
            (commissioning?.steps ?? []).map((step) => ({
                step,
                fields: step.fields.flatMap((f) => {
                    const field = byKey.get(getFieldKey(f))
                    return field && family && hasFamilyAddress(field.parameter, family) ? [{ ...field, when: typeof f === 'string' ? undefined : f.when }] : []
                }),
                diagrams: step.diagrams ?? NO_DIAGRAMS,
            })),
        [commissioning, byKey, family]
    )
    const visibleSteps = steps
        .map((s, i) => ({
            ...s,
            index: i,
            fields: s.fields.filter((f) => shown(f.when, valueOf)),
            diagrams: s.diagrams.filter((d) => shown(d.when, valueOf)),
        }))
        .filter((s) => s.fields.length > 0 && shown(s.step.when, valueOf))

    // Связь поля и схемы: наведение или фокус подсвечивают пару, щелчок по схеме ведёт к полю (и на его шаг)
    const [hoverKey, setHoverKey] = useState<string | null>(null)
    const [focusKey, setFocusKey] = useState<string | null>(null)
    const [pendingFocus, setPendingFocus] = useState<string | null>(null)
    const fieldStep = useMemo(() => {
        const map = new Map<string, number>()
        steps.forEach((s, i) => s.fields.forEach((f) => map.set(f.parameter.key, i)))
        return map
    }, [steps])
    useEffect(() => {
        if (!pendingFocus) return
        const row = document.getElementById(fieldId(pendingFocus))
        row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        row?.querySelector<HTMLElement>('input, button, [role="combobox"]')?.focus()
        if (row) setFocusKey(pendingFocus)
        setPendingFocus(null)
    }, [pendingFocus, index])

    // Всё, что мастер показывает и проверяет, читается один раз при открытии: поля, условия, источники вариантов, роли
    useEffect(() => {
        if (!open) return
        setIndex(0)
        setVisited(new Set([0]))
        setPickedDefaults(new Set())
        setWritten(false)
        setHoverKey(null)
        setFocusKey(null)
    }, [open])

    const started = useRef(false)
    useEffect(() => {
        if (!open) {
            started.current = false
            return
        }
        if (started.current || !connected || !commissioning) return
        started.current = true
        const keys = new Set<string>()
        for (const s of steps) {
            for (const f of s.fields) {
                keys.add(f.parameter.key)
                for (const k of Object.keys(f.when ?? {})) keys.add(k)
            }
            for (const k of Object.keys(s.step.when ?? {})) keys.add(k)
            for (const d of s.diagrams) for (const k of [...getDiagramKeys(d), ...Object.keys(d.when ?? {})]) keys.add(k)
        }
        for (const k of Object.values(commissioning.roles ?? {})) keys.add(k)
        for (const k of getVariantSourceKeys(steps.flatMap((s) => s.fields.map((f) => f.parameter)))) keys.add(k)
        const readable = [...keys].filter((k) => {
            const p = byKey.get(k)?.parameter
            return p && isReadable(p) && family && hasFamilyAddress(p, family)
        })
        if (readable.length > 0) void actions.read({ keys: readable })
    }, [open, connected, commissioning, steps, byKey, family, actions])

    // Проверки шильдика: роли → значения; мощность — в кВт по единице профиля
    const warnings = useMemo((): CommissioningWarning[] => {
        const roles = commissioning?.roles ?? {}
        const data: MotorData = {}
        for (const [role, key] of Object.entries(roles) as [CommissioningRole, string][]) {
            const v = valueOf(key)
            if (v === undefined) continue
            if (role === 'motor.ratedPower') {
                const p = byKey.get(key)?.parameter
                const kw = p ? powerToKw(v, getUnit(p, 'en')) : null
                if (kw !== null) data[role] = kw
            } else data[role] = v
        }
        return checkMotorData(data)
        // valueOf читает cells — пересчёт при каждом новом значении
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [commissioning, byKey, cells])

    const keyRole = useMemo(() => {
        const map = new Map<string, CommissioningRole>()
        for (const [role, key] of Object.entries(commissioning?.roles ?? {}) as [CommissioningRole, string][]) map.set(key, role)
        return map
    }, [commissioning])
    const stepWarnings = (keys: string[]) => warnings.filter((w) => keys.some((k) => w.roles.includes(keyRole.get(k)!)))

    const plan = useMemo((): PlanRow[] => {
        const rows: PlanRow[] = []
        for (const s of visibleSteps) {
            for (const field of s.fields) {
                const p = field.parameter
                const current = cells.values?.[p.key]?.value
                const edit = cells.edits?.[p.key]
                if (edit !== undefined) {
                    rows.push({ step: s.step, field, kind: 'edited', value: edit, current })
                    continue
                }
                const fallback = getParameterDefault(p)
                const variant = getVariantResolution(p)
                let reason: PlanRow['reason']
                if (isConnectionParameter(p)) reason = 'connection'
                else if (variant && variant.missing.length > 0) reason = 'variant'
                else if (fallback === undefined || p.access === 'w') reason = 'noDefault'
                if (reason || fallback === undefined) {
                    rows.push({ step: s.step, field, kind: 'keep', value: undefined, current, reason })
                } else if (current !== undefined && valuesEqual(p, current, fallback)) {
                    rows.push({ step: s.step, field, kind: 'same', value: fallback, current })
                } else {
                    rows.push({ step: s.step, field, kind: 'default', value: fallback, current })
                }
            }
        }
        return rows
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [steps, cells])

    const toWrite = plan.filter((r) => r.kind === 'edited' || (r.kind === 'default' && pickedDefaults.has(r.field.parameter.key)))

    const context = useMemo<ParameterContextValue | null>(
        () =>
            family
                ? { deviceId, toggleFavorite: () => undefined, family, connected, writing: actions.writing, write: actions.write }
                : null,
        [deviceId, family, connected, actions.writing, actions.write]
    )

    if (!device || !profile || !commissioning || !context) return null

    const atSummary = index === SUMMARY
    const position = visibleSteps.findIndex((s) => s.index === index)
    const current = atSummary ? null : visibleSteps[position] ?? visibleSteps[0] ?? null

    const env: DiagramEnv = {
        valueOf,
        edited: (key) => cells.edits?.[key] !== undefined,
        param: (key) => byKey.get(key)?.parameter,
        roles: commissioning.roles ?? {},
        active: hoverKey ?? focusKey,
        hover: setHoverKey,
        pick: (key) => {
            const target = fieldStep.get(key)
            if (target === undefined) return
            if (current?.index !== target) go(target)
            setPendingFocus(key)
        },
        canPick: (key) => fieldStep.has(key),
        line:
            environment?.kind === 'modbus-rtu'
                ? { port: environment.link.port, serial: environment.link, slaveId: parseDeviceAddress('modbus-rtu', device.address)?.slaveId }
                : undefined,
        t,
        locale,
    }

    const go = (next: number) => {
        setIndex(next)
        setVisited((v) => new Set(v).add(next))
    }
    const goBy = (delta: number) => {
        const at = atSummary ? visibleSteps.length : Math.max(0, position)
        const next = at + delta
        if (next >= visibleSteps.length) go(SUMMARY)
        else if (next >= 0) go(visibleSteps[next].index)
    }

    const applyPreset = (preset: CommissioningPreset) => {
        const store = useProjectStore.getState()
        for (const [key, value] of Object.entries(preset.values)) {
            const p = byKey.get(key)?.parameter
            if (p) store.commitEdit(deviceId, p, value)
        }
    }
    const presetActive = (preset: CommissioningPreset) =>
        Object.entries(preset.values).every(([key, value]) => {
            const p = byKey.get(key)?.parameter
            const v = valueOf(key)
            return p !== undefined && v !== undefined && valuesEqual(p, v, value)
        })

    async function writeAll() {
        const store = useProjectStore.getState()
        const defaults = toWrite.filter((r) => r.kind === 'default')
        for (const r of defaults) store.commitEdit(deviceId, r.field.parameter, r.value!)
        const ok = await actions.write(toWrite.map((r) => r.field.parameter.key))
        // Отмена или ошибка: значения по умолчанию не остаются правками в таблице — сводка предложит их снова
        const left = useProjectStore.getState().edits[deviceId] ?? {}
        const pending = defaults.map((r) => r.field.parameter.key).filter((k) => k in left)
        if (pending.length > 0) store.clearEdits(deviceId, pending)
        if (ok) setWritten(true)
    }

    const stepTitle = (step: CommissioningStep) =>
        (COMMISSIONING_STEPS as readonly string[]).includes(step.id) ? t(`commissioning.step.${step.id as (typeof COMMISSIONING_STEPS)[number]}`) : localize(step.title!, locale)
    const stepHint = (step: CommissioningStep) =>
        localizeOptional(step.description, locale) ??
        ((COMMISSIONING_STEPS as readonly string[]).includes(step.id) ? t(`commissioning.hint.${step.id as (typeof COMMISSIONING_STEPS)[number]}`) : undefined)

    const editedIn = (keys: string[]) => keys.filter((k) => cells.edits?.[k] !== undefined).length

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex h-[88vh] max-w-[min(1180px,96vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(1180px,96vw)]">
                <div className="flex h-11 shrink-0 items-center gap-2 border-b px-4 pr-12">
                    <Rocket className="h-4 w-4 text-primary" />
                    <DialogTitle className="text-sm font-medium">{t('commissioning.title')}</DialogTitle>
                    <DialogDescription className="truncate text-sm text-muted-foreground">
                        · {device.name} · {profile.vendor} {profile.model}
                    </DialogDescription>
                    {actions.reading && (
                        <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            {t('commissioning.reading')}
                        </span>
                    )}
                </div>

                <ParameterContextProvider value={context}>
                    <div className="flex min-h-0 flex-1">
                        {/* --- шаги --- */}
                        <nav className="w-60 shrink-0 overflow-y-auto border-r bg-card/40 p-2">
                            {visibleSteps.map((s, n) => {
                                const keys = s.fields.map((f) => f.parameter.key)
                                const edited = editedIn(keys)
                                const warn = stepWarnings(keys).length > 0
                                const active = current?.index === s.index
                                return (
                                    <button
                                        key={s.step.id}
                                        type="button"
                                        onClick={() => go(s.index)}
                                        className={cn(
                                            'mb-0.5 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm',
                                            active ? 'bg-primary/15 text-foreground' : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                                        )}
                                    >
                                        <StepMark n={n + 1} warn={warn} done={visited.has(s.index) && !active} />
                                        <span className="min-w-0 flex-1 truncate">{stepTitle(s.step)}</span>
                                        {edited > 0 && (
                                            <span className="rounded bg-status-warning/20 px-1 text-[10px] font-medium text-status-warning">{edited}</span>
                                        )}
                                    </button>
                                )
                            })}
                            <button
                                type="button"
                                onClick={() => go(SUMMARY)}
                                className={cn(
                                    'mt-2 flex w-full items-center gap-2 rounded-md border-t px-2 py-1.5 pt-2.5 text-left text-sm',
                                    atSummary ? 'bg-primary/15 text-foreground' : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                                )}
                            >
                                <ListChecks className="h-4 w-4 shrink-0" />
                                <span className="flex-1">{t('commissioning.summary')}</span>
                                {toWrite.length > 0 && <span className="text-[10px] text-muted-foreground">{toWrite.length}</span>}
                            </button>
                        </nav>

                        {/* --- шаг или сводка --- */}
                        <div className="flex min-w-0 flex-1 flex-col">
                            {!connected && (
                                <div className="shrink-0 border-b bg-status-warning/10 px-4 py-2 text-xs text-status-warning">
                                    {t('commissioning.offline')}
                                </div>
                            )}
                            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                                {atSummary ? (
                                    <Summary
                                        plan={plan}
                                        picked={pickedDefaults}
                                        onToggle={(key) =>
                                            setPickedDefaults((s) => {
                                                const next = new Set(s)
                                                if (next.has(key)) next.delete(key)
                                                else next.add(key)
                                                return next
                                            })
                                        }
                                        stepTitle={stepTitle}
                                        warnings={warnings}
                                        written={written}
                                    />
                                ) : current ? (
                                    <>
                                        <h3 className="text-base font-medium">{stepTitle(current.step)}</h3>
                                        {stepHint(current.step) && <p className="mt-1 text-sm text-muted-foreground">{stepHint(current.step)}</p>}

                                        {current.step.presets && current.step.presets.length > 0 && (
                                            <div className="mt-4 flex flex-wrap items-center gap-2">
                                                <span className="text-xs text-muted-foreground">{t('commissioning.presets')}</span>
                                                {current.step.presets.map((preset, i) => {
                                                    const on = presetActive(preset)
                                                    const hint = localizeOptional(preset.hint, locale)
                                                    return (
                                                        <Button
                                                            key={i}
                                                            variant={on ? 'secondary' : 'outline'}
                                                            size="sm"
                                                            title={hint}
                                                            onClick={() => applyPreset(preset)}
                                                            className={cn(on && 'ring-1 ring-primary/50')}
                                                        >
                                                            {on && <Check className="h-3.5 w-3.5" />}
                                                            {localize(preset.label, locale)}
                                                        </Button>
                                                    )
                                                })}
                                            </div>
                                        )}
                                        {current.step.presets?.map((preset, i) =>
                                            presetActive(preset) && preset.hint ? (
                                                <p key={i} className="mt-2 text-xs text-primary">
                                                    {localize(preset.hint, locale)}
                                                </p>
                                            ) : null
                                        )}

                                        <div
                                            className={cn(
                                                'mt-4 gap-4',
                                                current.diagrams.length > 0 && 'grid xl:grid-cols-[minmax(0,1fr)_340px]'
                                            )}
                                        >
                                            <div className="min-w-0">
                                                <div className="divide-y divide-border/50 rounded-md border">
                                                    {current.fields.map((f) => (
                                                        <FieldRow
                                                            key={f.parameter.key}
                                                            field={f}
                                                            cells={cells}
                                                            active={(hoverKey ?? focusKey) === f.parameter.key}
                                                            onHover={setHoverKey}
                                                            onFocusKey={setFocusKey}
                                                        />
                                                    ))}
                                                </div>
                                                <WarningList warnings={stepWarnings(current.fields.map((f) => f.parameter.key))} />
                                            </div>
                                            {current.diagrams.length > 0 && (
                                                <div className="mt-4 xl:sticky xl:top-0 xl:mt-0 xl:self-start">
                                                    <StepDiagrams diagrams={current.diagrams} env={env} />
                                                </div>
                                            )}
                                        </div>
                                    </>
                                ) : (
                                    <p className="text-sm text-muted-foreground">{t('commissioning.empty')}</p>
                                )}
                            </div>

                            <div className="flex shrink-0 items-center gap-2 border-t px-4 py-2.5">
                                <Button variant="ghost" size="sm" disabled={!atSummary && position <= 0} onClick={() => goBy(-1)}>
                                    <ChevronLeft className="h-4 w-4" />
                                    {t('commissioning.back')}
                                </Button>
                                <span className="text-xs text-muted-foreground">
                                    {atSummary
                                        ? t('commissioning.summary')
                                        : t('commissioning.stepOf', { n: position + 1, total: visibleSteps.length })}
                                </span>
                                <div className="ml-auto flex items-center gap-2">
                                    {atSummary ? (
                                        written ? (
                                            <>
                                                <Button variant="outline" size="sm" onClick={() => setTemplateOpen(true)}>
                                                    {t('template.menuSave')}
                                                </Button>
                                                <Button size="sm" onClick={() => onOpenChange(false)}>
                                                    {t('commissioning.done')}
                                                </Button>
                                            </>
                                        ) : (
                                            <Button
                                                size="sm"
                                                disabled={!connected || actions.writing || toWrite.length === 0}
                                                title={connected ? undefined : t('connection.offHint')}
                                                onClick={() => void writeAll()}
                                            >
                                                {actions.writing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                                                {t('commissioning.write', { count: toWrite.length })}
                                            </Button>
                                        )
                                    ) : (
                                        <Button size="sm" onClick={() => goBy(1)}>
                                            {position + 1 >= visibleSteps.length ? t('commissioning.toSummary') : t('commissioning.next')}
                                            <ChevronRight className="h-4 w-4" />
                                        </Button>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </ParameterContextProvider>
                <SaveTemplateDialog open={templateOpen} onOpenChange={setTemplateOpen} deviceId={deviceId} />
            </DialogContent>
        </Dialog>
    )
}

// =============================================================================
// ЧАСТИ
// =============================================================================

function StepMark({ n, warn, done }: { n: number; warn: boolean; done: boolean }) {
    if (warn) return <AlertTriangle className="h-4 w-4 shrink-0 text-status-warning" />
    return (
        <span
            className={cn(
                'flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold',
                done ? 'bg-status-online/20 text-status-online' : 'bg-muted text-muted-foreground'
            )}
        >
            {done ? <Check className="h-3 w-3" /> : n}
        </span>
    )
}

interface FieldRowProps {
    field: Field
    cells: DeviceCells
    /** Подсвечено вместе с элементом схемы. */
    active: boolean
    onHover: (key: string | null) => void
    onFocusKey: (key: string | null) => void
}

/** Поле шага: название и описание, ячейка значения; под ней — значение по умолчанию (запишется, только если отметить его в итоге). */
function FieldRow({ field, cells, active, onHover, onFocusKey }: FieldRowProps) {
    const { t, locale } = useTranslation()
    const p = field.parameter
    const description = localizeOptional(p.description, locale)
    const fallback = getParameterDefault(p)
    const variant = getVariantResolution(p)
    const { running, ...cell } = cellState(cells, p.key)

    let hint: string | null = null
    if (isConnectionParameter(p)) hint = t('commissioning.field.connection')
    else if (variant && variant.missing.length > 0) hint = t('commissioning.field.variant')
    else if (fallback !== undefined) hint = t('commissioning.field.default', { value: withUnit(p, fallback, locale, t) })

    return (
        <div
            id={fieldId(p.key)}
            onMouseEnter={() => onHover(p.key)}
            onMouseLeave={() => onHover(null)}
            onFocusCapture={() => onFocusKey(p.key)}
            onBlurCapture={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onFocusKey(null)
            }}
            className={cn(
                'grid grid-cols-[minmax(0,1fr)_16rem] items-start gap-4 px-3 py-2 transition-colors',
                active && 'bg-sky-400/10 shadow-[inset_2px_0_0] shadow-sky-400'
            )}
        >
            <div className="min-w-0 pt-1">
                <div className="text-sm">
                    {localize(p.name, locale)} <span className="font-mono text-xs text-muted-foreground">{p.key}</span>
                </div>
                {description && <div className="text-xs text-muted-foreground">{description}</div>}
            </div>
            <div className="min-w-0">
                <ParameterCell parameter={p} section={field.section} running={running} {...cell} />
                {hint && <div className="truncate px-1 text-[11px] text-muted-foreground/80" title={hint}>{hint}</div>}
            </div>
        </div>
    )
}

function withUnit(p: ProfileParameter, value: ParameterValue, locale: 'ru' | 'en', t: Translate): string {
    const f = formatValue(p, value, locale)
    const text = f.known ? f.text : t('cell.unknownEnum', { value: f.text })
    const unit = getUnit(p, locale)
    return unit ? `${text} ${unit}` : text
}

function WarningList({ warnings }: { warnings: CommissioningWarning[] }) {
    const { t } = useTranslation()
    if (warnings.length === 0) return null
    return (
        <div className="mt-4 space-y-1.5 rounded-md border border-status-warning/40 bg-status-warning/10 p-3">
            {warnings.map((w) => (
                <div key={w.code} className="flex gap-2 text-sm text-status-warning">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{t(`commissioning.check.${w.code}`, w.params)}</span>
                </div>
            ))}
        </div>
    )
}

interface SummaryProps {
    plan: PlanRow[]
    /** Пропущенные поля, которым по отметке записать значение по умолчанию. */
    picked: Set<string>
    onToggle: (key: string) => void
    stepTitle: (step: CommissioningStep) => string
    warnings: CommissioningWarning[]
    written: boolean
}

const KIND_STYLE: Record<PlanKind, string> = {
    edited: 'text-status-warning',
    default: 'text-primary',
    same: 'text-muted-foreground',
    keep: 'text-muted-foreground',
}

function Summary({ plan, picked, onToggle, stepTitle, warnings, written }: SummaryProps) {
    const { t, locale } = useTranslation()
    const text = (p: ProfileParameter, v: ParameterValue | undefined) => (v === undefined ? '—' : withUnit(p, v, locale, t))
    let lastStep: string | null = null

    return (
        <>
            <h3 className="text-base font-medium">{t('commissioning.summary')}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{written ? t('commissioning.writtenHint') : t('commissioning.summaryHint')}</p>
            <WarningList warnings={warnings} />

            <table className="mt-4 w-full text-sm">
                <thead>
                    <tr className="border-b text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                        <th className="py-1.5 pr-3 font-medium">{t('commissioning.col.parameter')}</th>
                        <th className="py-1.5 pr-3 font-medium">{t('commissioning.col.device')}</th>
                        <th className="py-1.5 pr-3 font-medium">{t('commissioning.col.write')}</th>
                        <th className="py-1.5 font-medium">{t('commissioning.col.source')}</th>
                    </tr>
                </thead>
                <tbody>
                    {plan.flatMap((r) => {
                        const p = r.field.parameter
                        const rows: React.ReactNode[] = []
                        if (r.step.id !== lastStep) {
                            lastStep = r.step.id
                            rows.push(
                                <tr key={`s:${r.step.id}`}>
                                    <td colSpan={4} className="pb-1 pt-3 text-xs font-medium text-muted-foreground">
                                        {stepTitle(r.step)}
                                    </td>
                                </tr>
                            )
                        }
                        const skipped = r.kind === 'default' && !picked.has(p.key)
                        rows.push(
                            <tr key={p.key} className={cn('border-b border-border/40', (r.kind === 'same' || r.kind === 'keep' || skipped) && 'opacity-60')}>
                                <td className="py-1.5 pr-3">
                                    {localize(p.name, locale)} <span className="font-mono text-xs text-muted-foreground">{p.key}</span>
                                </td>
                                <td className="py-1.5 pr-3 font-mono text-xs">{text(p, r.current)}</td>
                                <td className="py-1.5 pr-3 font-mono text-xs">
                                    {r.kind === 'edited' || (r.kind === 'default' && !skipped) ? text(p, r.value) : '—'}
                                </td>
                                <td className={cn('py-1.5 text-xs', KIND_STYLE[r.kind])}>
                                    {r.kind === 'default' ? (
                                        <label className="flex cursor-pointer items-center gap-1.5">
                                            <input type="checkbox" checked={!skipped} onChange={() => onToggle(p.key)} className="accent-primary" />
                                            {t('commissioning.field.default', { value: text(p, r.value) })}
                                        </label>
                                    ) : r.kind === 'keep' && r.reason ? (
                                        t(`commissioning.reason.${r.reason}`)
                                    ) : (
                                        t(`commissioning.kind.${r.kind}`)
                                    )}
                                </td>
                            </tr>
                        )
                        return rows
                    })}
                </tbody>
            </table>
            {plan.length === 0 && <p className="mt-4 text-sm text-muted-foreground">{t('commissioning.empty')}</p>}
        </>
    )
}
