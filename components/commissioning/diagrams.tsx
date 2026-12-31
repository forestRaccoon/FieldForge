'use client'

import type { ReactNode } from 'react'
import { matchesCondition } from '@core/models'
import type { CommissioningDiagram, CommissioningRole, Locale, ProfileParameter, SerialFormat, VariantCondition, WiringTerminal } from '@core/models'
import { formatValue, getUnit, localize, rampTimes } from '@core/values'
import { cn } from '@lib/utils'
import type { Translate } from '@/messages'

// =============================================================================
// ЖИВЫЕ СХЕМЫ МАСТЕРА: перерисовываются от введённых значений
// =============================================================================
//
// Профиль только говорит, какие параметры куда подставить (CommissioningDiagram); рисунок общий для всех ПЧ.
// Элемент схемы связан с полем: наведение подсвечивает поле, щелчок ведёт к нему — и наоборот.

export interface DiagramEnv {
    /** Число параметра: правка, прочитанное или сохранённое в проекте. */
    valueOf: (key: string) => number | undefined
    /** Значение введено, но ещё не записано. */
    edited: (key: string) => boolean
    param: (key: string) => ProfileParameter | undefined
    roles: Partial<Record<CommissioningRole, string>>
    /** Поле под курсором или в фокусе. */
    active: string | null
    hover: (key: string | null) => void
    pick: (key: string) => void
    canPick: (key: string) => boolean
    /** Порт проекта, через который идёт обмен с ПЧ (линия Modbus RTU), и адрес ПЧ в проекте. */
    line?: { port: string; serial: SerialFormat; slaveId?: number }
    t: Translate
    locale: Locale
}

/** Цвета схем: данные — синим, подсвеченное — цветом текста, правка — жёлтым, как в таблице параметров. */
const C = {
    line: 'stroke-primary',
    lineOn: 'stroke-foreground',
    fill: 'fill-primary',
    text: 'fill-muted-foreground',
    textOn: 'fill-foreground',
    edited: 'fill-status-warning',
    axis: 'stroke-muted-foreground',
    error: 'fill-status-error',
}

export function StepDiagrams({ diagrams, env }: { diagrams: CommissioningDiagram[]; env: DiagramEnv }) {
    return (
        <div className="space-y-3">
            {diagrams.map((d, i) => (
                <Diagram key={i} d={d} env={env} />
            ))}
        </div>
    )
}

function Diagram({ d, env }: { d: CommissioningDiagram; env: DiagramEnv }) {
    switch (d.kind) {
        case 'nameplate':
            return <Nameplate env={env} />
        case 'autotune':
            return <Autotune d={d} env={env} />
        case 'source':
            return <Source d={d} env={env} />
        case 'analog':
            return <Analog d={d} env={env} />
        case 'ramp':
            return <Ramp d={d} env={env} />
        case 'terminals':
            return <Terminals d={d} env={env} />
        case 'control':
            return <Control d={d} env={env} />
        case 'protection':
            return <Protections d={d} env={env} />
        case 'link':
            return <Link d={d} env={env} />
    }
}

// =============================================================================
// ОБЩЕЕ
// =============================================================================

function Card({ title, caption, children }: { title: string; caption?: ReactNode; children: ReactNode }) {
    return (
        <figure className="rounded-lg border bg-card/40 p-3">
            <figcaption className="mb-2 text-xs font-medium text-muted-foreground">{title}</figcaption>
            {children}
            {caption && <p className="mt-2 text-[11px] leading-snug text-muted-foreground">{caption}</p>}
        </figure>
    )
}

/** Значение с единицей, как в таблице; нет значения — «—». */
function shownValue(env: DiagramEnv, key: string | undefined): string {
    const p = key ? env.param(key) : undefined
    const v = key ? env.valueOf(key) : undefined
    if (!p || v === undefined) return '—'
    const f = formatValue(p, v, env.locale)
    const unit = getUnit(p, env.locale)
    return unit ? `${f.text} ${unit}` : f.text
}

function num(env: DiagramEnv, n: number, digits = 1): string {
    return n.toLocaleString(env.locale, { maximumFractionDigits: digits })
}

/** Элемент SVG, связанный с полем мастера. */
function Hot({ env, k, children }: { env: DiagramEnv; k?: string; children: (on: boolean) => ReactNode }) {
    if (!k) return <>{children(false)}</>
    const p = env.param(k)
    return (
        <g
            onMouseEnter={() => env.hover(k)}
            onMouseLeave={() => env.hover(null)}
            onClick={() => env.pick(k)}
            className={env.canPick(k) ? 'cursor-pointer' : undefined}
        >
            {p && <title>{localize(p.name, env.locale)}</title>}
            {children(env.active === k)}
        </g>
    )
}

/** То же для HTML-элементов (шильдик, клеммник). */
function hotProps(env: DiagramEnv, k: string) {
    const p = env.param(k)
    return {
        onMouseEnter: () => env.hover(k),
        onMouseLeave: () => env.hover(null),
        onClick: () => env.pick(k),
        title: p ? localize(p.name, env.locale) : undefined,
        className: cn(
            'rounded transition-colors',
            env.canPick(k) && 'cursor-pointer hover:bg-accent/40',
            env.active === k && 'bg-primary/15 ring-1 ring-primary/50'
        ),
    }
}

function valueClass(env: DiagramEnv, key: string | undefined, on: boolean): string {
    if (key && env.edited(key)) return C.edited
    return on ? C.textOn : C.text
}

/** Какому набору принадлежит значение: { vf: [2], sensorless: [0, 1] } и 1 → 'sensorless'. */
function classify<K extends string>(v: number | undefined, sets: Partial<Record<K, number[]>>): K | null {
    if (v === undefined) return null
    for (const [name, values] of Object.entries(sets) as [K, number[] | undefined][]) if (values?.includes(v)) return name
    return null
}

/** Условие показа, как у полей мастера: значение не известно — показываем. */
function shownWhen(env: DiagramEnv, when: Record<string, VariantCondition> | undefined): boolean {
    return Object.entries(when ?? {}).every(([key, condition]) => {
        const v = env.valueOf(key)
        return v === undefined || matchesCondition(v, condition)
    })
}

// =============================================================================
// ШИЛЬДИК И СХЕМА ОБМОТОК
// =============================================================================

const PLATE: { role: CommissioningRole; label: string }[] = [
    { role: 'motor.ratedPower', label: 'P' },
    { role: 'motor.ratedVoltage', label: 'U' },
    { role: 'motor.ratedCurrent', label: 'I' },
    { role: 'motor.ratedFrequency', label: 'f' },
    { role: 'motor.ratedSpeed', label: 'n' },
    { role: 'motor.cosPhi', label: 'cos φ' },
]

function Nameplate({ env }: { env: DiagramEnv }) {
    const { t } = env
    const rows = PLATE.flatMap((r) => (env.roles[r.role] ? [{ ...r, key: env.roles[r.role]! }] : []))

    // Схему соединения по напряжению не угадать: при 400 В двигатель 230/400 — звездой, 400/690 — треугольником
    return (
        <Card title={t('commissioning.d.nameplate')} caption={t('commissioning.d.np.hint')}>
            <div className="relative rounded-md border-2 border-foreground/25 bg-muted px-4 py-3 font-mono">
                {['left-1 top-1', 'right-1 top-1', 'bottom-1 left-1', 'bottom-1 right-1'].map((at) => (
                    <span key={at} className={cn('absolute h-1.5 w-1.5 rounded-full bg-muted-foreground/50', at)} />
                ))}
                <div className="mb-1.5 text-center text-[10px] tracking-[0.2em] text-muted-foreground">3~ MOTOR</div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                    {rows.map((r) => (
                        <div key={r.role} {...hotProps(env, r.key)}>
                            <div className="flex items-baseline justify-between gap-2 px-1">
                                <span className="text-[10px] text-muted-foreground">{r.label}</span>
                                <span className={cn('truncate text-xs', env.edited(r.key) ? 'text-status-warning' : 'text-foreground')}>
                                    {shownValue(env, r.key)}
                                </span>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
                <WindingBox kind="star" label={t('commissioning.d.np.starLabel')} />
                <WindingBox kind="delta" label={t('commissioning.d.np.deltaLabel')} />
            </div>
        </Card>
    )
}

/** Клеммная коробка двигателя: перемычки звезды (нижний ряд) или треугольника (три вертикальные). */
function WindingBox({ kind, label }: { kind: 'star' | 'delta'; label: string }) {
    const top = [
        { x: 22, name: 'U1' },
        { x: 50, name: 'V1' },
        { x: 78, name: 'W1' },
    ]
    const bottom = [
        { x: 22, name: 'W2' },
        { x: 50, name: 'U2' },
        { x: 78, name: 'V2' },
    ]
    return (
        <div className="rounded-md border px-1 pb-1 pt-0.5 text-center">
            <svg viewBox="0 0 100 64" className="mx-auto w-full max-w-[140px]" aria-hidden>
                {top.map((p) => (
                    <line key={p.name} x1={p.x} y1={2} x2={p.x} y2={12} className={C.axis} strokeWidth={1.2} />
                ))}
                {kind === 'star' ? (
                    <line x1={22} y1={46} x2={78} y2={46} className={C.line} strokeWidth={4} strokeLinecap="round" />
                ) : (
                    top.map((p) => <line key={p.name} x1={p.x} y1={20} x2={p.x} y2={46} className={C.line} strokeWidth={4} strokeLinecap="round" />)
                )}
                {[...top.map((p) => ({ ...p, y: 20 })), ...bottom.map((p) => ({ ...p, y: 46 }))].map((p) => (
                    <g key={p.name}>
                        <circle cx={p.x} cy={p.y} r={8} className="fill-card stroke-muted-foreground" strokeWidth={1} />
                        <text x={p.x} y={p.y} fontSize={6.5} textAnchor="middle" dominantBaseline="central" className={C.textOn}>
                            {p.name}
                        </text>
                    </g>
                ))}
            </svg>
            <div className="text-[11px] text-foreground">{label}</div>
        </div>
    )
}

// =============================================================================
// АВТОНАСТРОЙКА
// =============================================================================

function Autotune({ d, env }: { d: Extract<CommissioningDiagram, { kind: 'autotune' }>; env: DiagramEnv }) {
    const { t } = env
    const v = env.valueOf(d.key)
    const state = v === undefined ? 'none' : d.rotating?.includes(v) ? 'rotating' : d.static?.includes(v) ? 'static' : 'none'
    const gap = state === 'rotating' ? 18 : 0

    return (
        <Card title={t('commissioning.d.autotune')} caption={t(`commissioning.d.at.${state}`)}>
            <Hot env={env} k={d.key}>
                {(on) => (
                    <svg viewBox="0 0 320 96" className="w-full" aria-hidden>
                        <g className={cn(state === 'none' && 'opacity-50')}>
                            {/* двигатель с рёбрами и валом */}
                            <rect x={14} y={22} width={96} height={48} rx={7} className={cn('fill-card', on ? C.lineOn : C.axis)} strokeWidth={1.5} />
                            {[30, 42, 54, 66, 78, 90].map((x) => (
                                <line key={x} x1={x} y1={26} x2={x} y2={66} className={C.axis} strokeWidth={0.8} opacity={0.5} />
                            ))}
                            <text x={62} y={50} fontSize={12} textAnchor="middle" dominantBaseline="central" className={C.textOn}>
                                M 3~
                            </text>
                            <line x1={110} y1={46} x2={146} y2={46} className={C.axis} strokeWidth={3} />
                            {/* муфта: при автонастройке с вращением половины разведены */}
                            <rect x={146} y={32} width={8} height={28} rx={1.5} className={cn(state === 'rotating' ? 'fill-status-warning' : 'fill-muted-foreground')} />
                            <rect x={156 + gap} y={32} width={8} height={28} rx={1.5} className={cn(state === 'rotating' ? 'fill-status-warning' : 'fill-muted-foreground')} />
                            <line x1={164 + gap} y1={46} x2={196 + gap} y2={46} className={C.axis} strokeWidth={3} />
                            <rect x={196 + gap} y={24} width={110 - gap} height={44} rx={5} className="fill-card stroke-muted-foreground" strokeWidth={1.2} strokeDasharray={state === 'rotating' ? '4 3' : undefined} />
                            <text x={251 + gap / 2} y={46} fontSize={10} textAnchor="middle" dominantBaseline="central" className={C.text}>
                                {t('commissioning.d.at.load')}
                            </text>
                            {state === 'rotating' && (
                                <>
                                    {/* стрелка вращения над валом */}
                                    <path d="M 118 30 A 12 12 0 1 1 136 30" fill="none" className={C.line} strokeWidth={1.6} />
                                    <path d="M 136 30 l -5 -1 l 3 4 z" className={C.fill} />
                                    <text x={164} y={84} fontSize={9.5} textAnchor="middle" className="fill-status-warning">
                                        {t('commissioning.d.at.decouple')}
                                    </text>
                                </>
                            )}
                            {state === 'static' && (
                                <path d="M 40 84 q 6 -8 12 0 t 12 0 t 12 0 t 12 0" fill="none" className={C.line} strokeWidth={1.5} />
                            )}
                        </g>
                    </svg>
                )}
            </Hot>
        </Card>
    )
}

// =============================================================================
// ИСТОЧНИК КОМАНД И ПОДКЛЮЧЕНИЕ КНОПОК
// =============================================================================

type SourceDiagram = Extract<CommissioningDiagram, { kind: 'source' }>

function Source({ d, env }: { d: SourceDiagram; env: DiagramEnv }) {
    const { t } = env
    const v = env.valueOf(d.key)
    const sources = (
        [
            ['keypad', d.keypad],
            ['terminals', d.terminals],
            ['network', d.network],
        ] as const
    ).filter(([, values]) => values !== undefined)
    const active = v === undefined ? null : sources.find(([, values]) => values!.includes(v))?.[0] ?? null
    const rowH = 104 / Math.max(sources.length, 1)

    return (
        <>
            <Card title={t('commissioning.d.source')} caption={active ? undefined : t('commissioning.d.src.unknown')}>
                <Hot env={env} k={d.key}>
                    {(on) => (
                        <svg viewBox="0 0 320 112" className="w-full" aria-hidden>
                            <defs>
                                <marker id="ff-arrow" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
                                    <path d="M0 0 L8 4 L0 8 z" className={C.fill} />
                                </marker>
                            </defs>
                            {sources.map(([name], i) => {
                                const y = 4 + i * rowH + (rowH - 28) / 2
                                const lit = active === name
                                return (
                                    <g key={name} opacity={lit ? 1 : 0.45}>
                                        <rect x={6} y={y} width={112} height={28} rx={6} className={cn('fill-card', lit ? C.line : C.axis)} strokeWidth={lit ? 2 : 1} />
                                        <text x={62} y={y + 14} fontSize={11} textAnchor="middle" dominantBaseline="central" className={lit ? C.textOn : C.text}>
                                            {t(`commissioning.d.src.${name}`)}
                                        </text>
                                        <line
                                            x1={118}
                                            y1={y + 14}
                                            x2={214}
                                            y2={56}
                                            className={lit ? C.line : C.axis}
                                            strokeWidth={lit ? 2 : 1}
                                            strokeDasharray={lit ? undefined : '4 4'}
                                            markerEnd={lit ? 'url(#ff-arrow)' : undefined}
                                        />
                                    </g>
                                )
                            })}
                            <rect x={216} y={26} width={98} height={60} rx={8} className={cn('fill-card', on ? C.lineOn : C.axis)} strokeWidth={1.5} />
                            <text x={265} y={56} fontSize={13} fontWeight={600} textAnchor="middle" dominantBaseline="central" className={C.textOn}>
                                {t('commissioning.d.src.drive')}
                            </text>
                        </svg>
                    )}
                </Hot>
            </Card>
            {active === 'terminals' && d.wiring && <Wiring w={d.wiring} env={env} />}
        </>
    )
}

type Wiring = NonNullable<SourceDiagram['wiring']>

/** Клемма команды: постоянная или те входы, которым сейчас назначена нужная функция. */
function resolveTerminal(env: DiagramEnv, w: Wiring, role: WiringTerminal): { label: string; key?: string; missing?: string } {
    if (typeof role === 'string') return { label: role }
    const found = (w.inputs ?? []).filter((input) => {
        const v = env.valueOf(input.key)
        return v !== undefined && role.functions.includes(v)
    })
    if (found.length > 0) return { label: found.map((f) => f.label).join(', '), key: found[0].key }
    // Название функции — из списка значений первого входа: так же, как оно написано в профиле
    const first = w.inputs?.[0]
    const p = first ? env.param(first.key) : undefined
    const name = p ? formatValue(p, role.functions[0], env.locale).text : String(role.functions[0])
    return { label: env.t('commissioning.d.w.missing'), missing: name }
}

function Wiring({ w, env }: { w: Wiring; env: DiagramEnv }) {
    const { t } = env
    const v = env.valueOf(w.key)
    const mode = v === undefined ? null : w.twoWire.values.includes(v) ? 'two' : w.threeWire?.values.includes(v) ? 'three' : null
    const spec = mode === 'two' ? w.twoWire : mode === 'three' ? w.threeWire! : null

    // Ветви от общего провода: тип контакта, подпись, клемма
    const branches: { contact: 'switch' | 'no' | 'nc'; label: string; terminal: ReturnType<typeof resolveTerminal> }[] = []
    if (spec && mode === 'two') {
        branches.push({ contact: 'switch', label: t('commissioning.d.w.forward'), terminal: resolveTerminal(env, w, spec.forward) })
        if (spec.reverse) branches.push({ contact: 'switch', label: t('commissioning.d.w.reverse'), terminal: resolveTerminal(env, w, spec.reverse) })
    } else if (spec) {
        if (spec.stop) branches.push({ contact: 'nc', label: t('commissioning.d.w.stop'), terminal: resolveTerminal(env, w, spec.stop) })
        branches.push({ contact: 'no', label: t('commissioning.d.w.start'), terminal: resolveTerminal(env, w, spec.forward) })
        if (spec.reverse) branches.push({ contact: 'no', label: t('commissioning.d.w.reverse'), terminal: resolveTerminal(env, w, spec.reverse) })
    }
    const missing = branches.find((b) => b.terminal.missing)?.terminal.missing
    const step = 224 / Math.max(branches.length, 1)

    return (
        <Card
            title={t('commissioning.d.wiring')}
            caption={
                <>
                    {mode ? t(mode === 'two' ? 'commissioning.d.w.twoHint' : 'commissioning.d.w.threeHint') : t('commissioning.d.w.unknown')}
                    {missing && <span className="mt-1 block text-status-error">{t('commissioning.d.w.missingHint', { function: missing })}</span>}
                </>
            }
        >
            <Hot env={env} k={w.key}>
                {(on) => (
                    <svg viewBox="0 0 320 124" className="w-full" aria-hidden>
                        {/* общий провод */}
                        <rect x={4} y={8} width={52} height={20} rx={4} className="fill-card stroke-muted-foreground" strokeWidth={1} />
                        <text x={30} y={18} fontSize={10} textAnchor="middle" dominantBaseline="central" className={C.textOn}>
                            {w.common}
                        </text>
                        <line x1={56} y1={18} x2={300} y2={18} className={on ? C.lineOn : C.axis} strokeWidth={1.5} />
                        {branches.map((b, i) => {
                            const x = 76 + (i + 0.5) * step
                            const k = b.terminal.key
                            return (
                                <Hot key={i} env={env} k={k}>
                                    {(lit) => (
                                        <g>
                                            <line x1={x} y1={18} x2={x} y2={44} className={C.axis} strokeWidth={1.2} />
                                            <Contact x={x} kind={b.contact} />
                                            <line x1={x} y1={70} x2={x} y2={92} className={C.axis} strokeWidth={1.2} />
                                            <text x={x + 12} y={58} fontSize={9.5} dominantBaseline="central" className={C.text}>
                                                {b.label}
                                            </text>
                                            <rect
                                                x={x - 28}
                                                y={92}
                                                width={56}
                                                height={20}
                                                rx={4}
                                                className={cn('fill-card', b.terminal.missing ? 'stroke-status-error' : lit ? C.lineOn : C.line)}
                                                strokeWidth={1.2}
                                            />
                                            <text
                                                x={x}
                                                y={102}
                                                fontSize={b.terminal.missing ? 8 : 10}
                                                textAnchor="middle"
                                                dominantBaseline="central"
                                                className={b.terminal.missing ? C.error : lit ? C.textOn : C.text}
                                            >
                                                {b.terminal.label}
                                            </text>
                                        </g>
                                    )}
                                </Hot>
                            )
                        })}
                    </svg>
                )}
            </Hot>
        </Card>
    )
}

/** Контакт на вертикальной ветви: переключатель с фиксацией, кнопка без фиксации (НО) или размыкающая (НЗ). */
function Contact({ x, kind }: { x: number; kind: 'switch' | 'no' | 'nc' }) {
    return (
        <g className={C.axis} strokeWidth={1.4} fill="none">
            <circle cx={x} cy={44} r={1.6} className="fill-muted-foreground" />
            <circle cx={x} cy={70} r={1.6} className="fill-muted-foreground" />
            {kind === 'nc' ? (
                <>
                    {/* замкнут: перемычка касается верхнего контакта, упор слева */}
                    <line x1={x} y1={70} x2={x + 9} y2={42} />
                    <line x1={x} y1={44} x2={x + 10} y2={44} />
                </>
            ) : (
                <line x1={x} y1={70} x2={x - 10} y2={48} />
            )}
            {kind !== 'switch' && (
                <>
                    {/* кнопка: толкатель пунктиром */}
                    <line x1={kind === 'nc' ? x + 3 : x - 5} y1={57} x2={x - 18} y2={57} strokeDasharray="2 2" />
                    <line x1={x - 18} y1={52} x2={x - 18} y2={62} />
                </>
            )}
        </g>
    )
}

// =============================================================================
// МАСШТАБ АНАЛОГОВОГО ВХОДА
// =============================================================================

function Analog({ d, env }: { d: Extract<CommissioningDiagram, { kind: 'analog' }>; env: DiagramEnv }) {
    const { t } = env
    const [lo, hi] = d.range
    const inMin = env.valueOf(d.inputMin)
    const inMax = env.valueOf(d.inputMax)
    const fmax = d.frequency ? env.valueOf(d.frequency) : undefined
    const percent = d.output === 'percent'
    const oMin = (d.outputMin ? env.valueOf(d.outputMin) : undefined) ?? 0
    const oMax = (d.outputMax ? env.valueOf(d.outputMax) : undefined) ?? (percent ? 100 : fmax)
    const unit = t(`commissioning.d.unit.${d.unit}`)

    const X0 = 46
    const X1 = 290
    const Y0 = 120
    const Y1 = 22
    if (inMin === undefined || inMax === undefined || oMax === undefined) {
        return (
            <Card title={t('commissioning.d.analog', { label: d.label })} caption={t('commissioning.d.notRead')}>
                <div className="h-6" />
            </Card>
        )
    }
    const yLo = Math.min(0, oMin, oMax)
    const yHi = Math.max(percent ? 100 : fmax ?? oMax, oMin, oMax) || 1
    const sx = (v: number) => X0 + ((Math.min(Math.max(v, lo), hi) - lo) / (hi - lo)) * (X1 - X0)
    const sy = (v: number) => Y0 - ((v - yLo) / (yHi - yLo)) * (Y0 - Y1)
    // Точки по возрастанию сигнала; за ними — значение крайней точки
    const [a, b] =
        inMin <= inMax
            ? [
                  { x: inMin, y: oMin, kx: d.inputMin, ky: d.outputMin },
                  { x: inMax, y: oMax, kx: d.inputMax, ky: d.outputMax },
              ]
            : [
                  { x: inMax, y: oMax, kx: d.inputMax, ky: d.outputMax },
                  { x: inMin, y: oMin, kx: d.inputMin, ky: d.outputMin },
              ]
    const outText = (v: number) => (percent ? `${num(env, v)} %` : `${num(env, v)} ${t('commissioning.d.unit.Hz')}`)
    const hz = (v: number) => (percent && fmax !== undefined ? `${num(env, (v * fmax) / 100)} ${t('commissioning.d.unit.Hz')}` : null)
    const path = `M ${X0} ${sy(a.y)} L ${sx(a.x)} ${sy(a.y)} L ${sx(b.x)} ${sy(b.y)} L ${X1} ${sy(b.y)}`

    return (
        <Card
            title={t('commissioning.d.analog', { label: d.label })}
            caption={t('commissioning.d.an.caption', {
                from: `${num(env, inMin)}–${num(env, inMax)} ${unit}`,
                to: `${outText(oMin)}–${outText(oMax)}${hz(oMin) !== null ? ` (${hz(oMin)}–${hz(oMax)})` : ''}`,
            })}
        >
            <svg viewBox="0 0 320 136" className="w-full" aria-hidden>
                {/* зона ниже первой точки: задание не меняется (обрыв 4–20 мА виден здесь) */}
                {sx(a.x) > X0 + 1 && <rect x={X0} y={Y1} width={sx(a.x) - X0} height={Y0 - Y1} className="fill-muted-foreground" opacity={0.08} />}
                <line x1={X0} y1={Y0} x2={X1 + 6} y2={Y0} className={C.axis} strokeWidth={1} />
                <line x1={X0} y1={Y0} x2={X0} y2={Y1 - 8} className={C.axis} strokeWidth={1} />
                <text x={X0 - 4} y={Y1 - 12} fontSize={9} className={C.text}>
                    {t('commissioning.d.an.output')}
                </text>
                {[lo, hi]
                    .filter((v) => Math.abs(sx(v) - sx(a.x)) > 22 && Math.abs(sx(v) - sx(b.x)) > 22)
                    .map((v) => (
                        <text key={v} x={sx(v)} y={Y0 + 13} fontSize={9} textAnchor="middle" className={C.text}>
                            {num(env, v)}
                        </text>
                    ))}
                <path d={path} fill="none" className={C.line} strokeWidth={2} strokeLinejoin="round" />
                {[a, b].map((p, i) => (
                    <g key={i}>
                        <line x1={sx(p.x)} y1={Y0} x2={sx(p.x)} y2={sy(p.y)} className={C.axis} strokeWidth={0.8} strokeDasharray="3 3" />
                        <line x1={X0} y1={sy(p.y)} x2={sx(p.x)} y2={sy(p.y)} className={C.axis} strokeWidth={0.8} strokeDasharray="3 3" />
                        <Hot env={env} k={p.kx}>
                            {(on) => (
                                <>
                                    <circle cx={sx(p.x)} cy={sy(p.y)} r={on ? 5 : 3.5} className={on ? 'fill-foreground' : C.fill} />
                                    <text x={sx(p.x)} y={Y0 + 13} fontSize={9.5} textAnchor="middle" className={valueClass(env, p.kx, on)}>
                                        {`${num(env, p.x)} ${unit}`}
                                    </text>
                                </>
                            )}
                        </Hot>
                        <Hot env={env} k={p.ky}>
                            {(on) => (
                                <text x={X0 - 4} y={sy(p.y)} fontSize={9.5} textAnchor="end" dominantBaseline="central" className={valueClass(env, p.ky, on)}>
                                    {outText(p.y)}
                                </text>
                            )}
                        </Hot>
                    </g>
                ))}
            </svg>
        </Card>
    )
}

// =============================================================================
// РАЗГОН, РАБОТА, ТОРМОЖЕНИЕ
// =============================================================================

function Ramp({ d, env }: { d: Extract<CommissioningDiagram, { kind: 'ramp' }>; env: DiagramEnv }) {
    const { t } = env
    const max = env.valueOf(d.maxFrequency)
    const high = d.highSpeed ? env.valueOf(d.highSpeed) : undefined
    const low = d.lowSpeed ? env.valueOf(d.lowSpeed) : undefined
    const base = d.base ? env.valueOf(d.base) : max
    const accel = env.valueOf(d.accel)
    const decel = env.valueOf(d.decel)
    const stopValue = d.stop ? env.valueOf(d.stop.key) : undefined
    const coast = d.stop !== undefined && stopValue !== undefined && d.stop.coast.includes(stopValue)
    const top = high !== undefined && max !== undefined ? Math.min(high, max) : high ?? max
    const times =
        top !== undefined && base !== undefined && accel !== undefined && decel !== undefined ? rampTimes({ top, base, accel, decel }) : null

    const X0 = 34
    const X1 = 306
    const Y0 = 118
    const Y1 = 24
    const W = X1 - X0
    // Ширина участков — по времени, но не уже 16 % и не шире 56 %: длинная рампа не схлопывает остальное
    const share = times && times.up + times.down > 0 ? times.up / (times.up + times.down) : 0.5
    const wUp = W * 0.7 * Math.min(Math.max(share, 0.23), 0.77)
    const wDown = W * 0.7 - wUp
    const yOf = (f: number) => (max ? Y0 - (Math.min(f, max) / max) * (Y0 - Y1) : Y1)
    const yTop = top !== undefined ? yOf(top) : Y1
    const A = { x: X0, y: Y0 }
    const B = { x: X0 + wUp, y: yTop }
    const Cc = { x: B.x + W * 0.3, y: yTop }
    const D = { x: Cc.x + wDown, y: Y0 }
    const sec = (s: number) => `${num(env, s)} ${t('commissioning.d.unit.s')}`
    const hzText = (f: number) => `${num(env, f)} ${t('commissioning.d.unit.Hz')}`

    return (
        <Card
            title={t('commissioning.d.ramp')}
            caption={
                times && top !== undefined && base !== undefined
                    ? t(coast ? 'commissioning.d.r.captionCoast' : 'commissioning.d.r.caption', {
                          base: hzText(base),
                          top: hzText(top),
                          up: sec(times.up),
                          down: sec(times.down),
                      })
                    : t('commissioning.d.notRead')
            }
        >
            <svg viewBox="0 0 320 140" className="w-full" aria-hidden>
                <line x1={X0} y1={Y0} x2={X1 + 8} y2={Y0} className={C.axis} strokeWidth={1} />
                <line x1={X0} y1={Y0} x2={X0} y2={Y1 - 14} className={C.axis} strokeWidth={1} />
                <text x={X0 + 4} y={Y1 - 14} fontSize={9} className={C.text}>
                    {`f, ${t('commissioning.d.unit.Hz')}`}
                </text>
                <text x={X1 + 8} y={Y0 + 12} fontSize={9} textAnchor="end" className={C.text}>
                    t
                </text>
                {max !== undefined && top !== undefined && top < max && (
                    <Hot env={env} k={d.maxFrequency}>
                        {(on) => (
                            <>
                                <line x1={X0} y1={Y1} x2={X1} y2={Y1} className={on ? C.lineOn : C.axis} strokeWidth={0.8} strokeDasharray="3 3" />
                                <text x={X1} y={Y1 - 4} fontSize={9} textAnchor="end" className={valueClass(env, d.maxFrequency, on)}>
                                    {`fmax ${hzText(max)}`}
                                </text>
                            </>
                        )}
                    </Hot>
                )}
                {low !== undefined && low > 0 && d.lowSpeed && (
                    <Hot env={env} k={d.lowSpeed}>
                        {(on) => (
                            <>
                                <line x1={X0} y1={yOf(low)} x2={X1} y2={yOf(low)} className={on ? C.lineOn : C.axis} strokeWidth={0.8} strokeDasharray="3 3" />
                                {Math.abs(yOf(low) - yTop) >= 10 && (
                                    <text x={X0 - 4} y={yOf(low)} fontSize={9.5} textAnchor="end" dominantBaseline="central" className={valueClass(env, d.lowSpeed, on)}>
                                        {num(env, low)}
                                    </text>
                                )}
                            </>
                        )}
                    </Hot>
                )}
                <Hot env={env} k={d.accel}>
                    {(on) => (
                        <>
                            <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} className={on ? C.lineOn : C.line} strokeWidth={on ? 3 : 2} strokeLinecap="round" />
                            <text x={(A.x + B.x) / 2 - 6} y={(A.y + B.y) / 2 - 4} fontSize={9.5} textAnchor="end" className={valueClass(env, d.accel, on)}>
                                {times ? sec(times.up) : '—'}
                            </text>
                        </>
                    )}
                </Hot>
                <Hot env={env} k={d.highSpeed ?? d.maxFrequency}>
                    {(on) => (
                        <>
                            <line x1={B.x} y1={B.y} x2={Cc.x} y2={Cc.y} className={on ? C.lineOn : C.line} strokeWidth={on ? 3 : 2} strokeLinecap="round" />
                            <line x1={X0 - 2} y1={B.y} x2={X0 + 2} y2={B.y} className={C.axis} strokeWidth={1} />
                            <text x={X0 - 4} y={B.y} fontSize={9.5} textAnchor="end" dominantBaseline="central" className={valueClass(env, d.highSpeed ?? d.maxFrequency, on)}>
                                {top !== undefined ? num(env, top) : '—'}
                            </text>
                            <text x={(B.x + Cc.x) / 2} y={B.y + 14} fontSize={9} textAnchor="middle" className={C.text}>
                                {t('commissioning.d.r.run')}
                            </text>
                        </>
                    )}
                </Hot>
                <Hot env={env} k={coast ? d.stop!.key : d.decel}>
                    {(on) =>
                        coast ? (
                            <>
                                {/* выбег: механизм останавливается сам, время неизвестно */}
                                <path
                                    d={`M ${Cc.x} ${Cc.y} C ${Cc.x + wDown * 0.25} ${Cc.y + (Y0 - Cc.y) * 0.75} ${Cc.x + wDown * 0.6} ${Y0 - 2} ${D.x} ${Y0}`}
                                    fill="none"
                                    className={on ? C.lineOn : C.axis}
                                    strokeWidth={on ? 3 : 2}
                                    strokeDasharray="5 4"
                                />
                            </>
                        ) : (
                            <>
                                <line x1={Cc.x} y1={Cc.y} x2={D.x} y2={D.y} className={on ? C.lineOn : C.line} strokeWidth={on ? 3 : 2} strokeLinecap="round" />
                                <text x={(Cc.x + D.x) / 2 + 6} y={(Cc.y + D.y) / 2 - 4} fontSize={9.5} className={valueClass(env, d.decel, on)}>
                                    {times ? sec(times.down) : '—'}
                                </text>
                            </>
                        )
                    }
                </Hot>
                <text x={(A.x + B.x) / 2} y={Y0 + 13} fontSize={9} textAnchor="middle" className={C.text}>
                    {t('commissioning.d.r.accel')}
                </text>
                <text x={(Cc.x + D.x) / 2} y={Y0 + 13} fontSize={9} textAnchor="middle" className={C.text}>
                    {t(coast ? 'commissioning.d.r.coast' : 'commissioning.d.r.decel')}
                </text>
            </svg>
        </Card>
    )
}

// =============================================================================
// КЛЕММНИК
// =============================================================================

function Terminals({ d, env }: { d: Extract<CommissioningDiagram, { kind: 'terminals' }>; env: DiagramEnv }) {
    const { t } = env
    return (
        <Card title={t('commissioning.d.terminals')}>
            <div className="space-y-3">
                {d.inputs && d.inputs.length > 0 && <Strip title={t('commissioning.d.t.inputs')} items={d.inputs} env={env} />}
                {d.outputs && d.outputs.length > 0 && <Strip title={t('commissioning.d.t.outputs')} items={d.outputs} env={env} />}
            </div>
        </Card>
    )
}

function Strip({ title, items, env }: { title: string; items: { label: string; key: string }[]; env: DiagramEnv }) {
    return (
        <div>
            <div className="mb-1 text-2xs font-medium text-muted-foreground">{title}</div>
            <div className="overflow-hidden rounded-md border">
                {items.map((item) => {
                    const v = env.valueOf(item.key)
                    const { className, ...hot } = hotProps(env, item.key)
                    return (
                        <div key={item.key} {...hot} className={cn(className, 'flex items-center gap-2 rounded-none border-b px-2 py-1 last:border-b-0')}>
                            {/* винт клеммы */}
                            <svg viewBox="0 0 12 12" className="h-3 w-3 shrink-0" aria-hidden>
                                <circle cx={6} cy={6} r={5} className="fill-muted stroke-muted-foreground" strokeWidth={1} />
                                <line x1={3} y1={6} x2={9} y2={6} className="stroke-muted-foreground" strokeWidth={1.2} />
                            </svg>
                            <span className="w-16 shrink-0 font-mono text-xs text-foreground">{item.label}</span>
                            <span
                                className={cn(
                                    'min-w-0 truncate text-xs',
                                    env.edited(item.key) ? 'text-status-warning' : v === 0 ? 'text-muted-foreground/60' : 'text-muted-foreground'
                                )}
                            >
                                {shownValue(env, item.key)}
                            </span>
                        </div>
                    )
                })}
            </div>
        </div>
    )
}

// =============================================================================
// РЕЖИМ УПРАВЛЕНИЯ, НАГРУЗКА, ДВИГАТЕЛЬ
// =============================================================================

type ControlDiagram = Extract<CommissioningDiagram, { kind: 'control' }>
const MODES = ['vf', 'sensorless', 'encoder'] as const
const MOTORS = ['induction', 'synchronous'] as const

function Control({ d, env }: { d: ControlDiagram; env: DiagramEnv }) {
    const { t } = env
    const mode = d.mode ? classify(env.valueOf(d.mode.key), { vf: d.mode.vf, sensorless: d.mode.sensorless, encoder: d.mode.encoder }) : null
    const load = d.load ? classify(env.valueOf(d.load.key), { constant: d.load.constant, variable: d.load.variable }) : null
    const motor = d.motor ? classify(env.valueOf(d.motor.key), { induction: d.motor.induction, synchronous: d.motor.synchronous }) : null
    const notes = [mode && t(`commissioning.d.ct.need.${mode}`), load && t(`commissioning.d.ct.load.${load}`)].filter((s): s is string => !!s)

    return (
        <Card title={t('commissioning.d.control')} caption={notes.length > 0 ? notes.join(' ') : t('commissioning.d.ct.unknown')}>
            <div className="space-y-3">
                {d.mode && (
                    <Choice
                        env={env}
                        k={d.mode.key}
                        active={mode}
                        items={MODES.filter((m) => d.mode![m] !== undefined).map((m) => ({
                            id: m,
                            title: t(`commissioning.d.ct.mode.${m}`),
                            sub: t(`commissioning.d.ct.for.${m}`),
                        }))}
                    />
                )}
                {d.load && <LoadCurves env={env} k={d.load.key} active={load} />}
                {d.motor && (
                    <Choice
                        env={env}
                        k={d.motor.key}
                        active={motor}
                        items={MOTORS.filter((m) => d.motor![m] !== undefined).map((m) => ({ id: m, title: t(`commissioning.d.ct.motor.${m}`) }))}
                    />
                )}
            </div>
        </Card>
    )
}

/** Плитки вариантов одного параметра: выбранная подсвечена. */
function Choice({ env, k, items, active }: { env: DiagramEnv; k: string; items: { id: string; title: string; sub?: string }[]; active: string | null }) {
    const { className, ...hot } = hotProps(env, k)
    return (
        <div {...hot} className={cn(className, 'grid gap-1.5 p-0.5')} style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
            {items.map((item) => {
                const on = item.id === active
                return (
                    <div key={item.id} className={cn('rounded-md border px-1.5 py-1.5 text-center', on ? 'border-primary bg-primary/10' : 'opacity-50')}>
                        <div className={cn('text-xs leading-tight', on ? (env.edited(k) ? 'text-status-warning' : 'text-foreground') : 'text-muted-foreground')}>
                            {item.title}
                        </div>
                        {item.sub && <div className="mt-0.5 text-[10px] leading-tight text-muted-foreground">{item.sub}</div>}
                    </div>
                )
            })}
        </div>
    )
}

/** Момент нагрузки от скорости: постоянный и квадратичный (вентилятор, насос); выбранный — сплошной линией. */
function LoadCurves({ env, k, active }: { env: DiagramEnv; k: string; active: 'constant' | 'variable' | null }) {
    const { t } = env
    const X0 = 30
    const X1 = 296
    const Y0 = 82
    const Y1 = 20
    const quad = Array.from({ length: 25 }, (_, i) => {
        const n = i / 24
        return `${i === 0 ? 'M' : 'L'} ${X0 + n * (X1 - X0)} ${Y0 - n * n * (Y0 - Y1)}`
    }).join(' ')
    const stroke = (name: 'constant' | 'variable', on: boolean) =>
        active === name
            ? { className: on ? C.lineOn : C.line, strokeWidth: on ? 3 : 2 }
            : { className: C.axis, strokeWidth: 1.2, strokeDasharray: '4 4', opacity: 0.6 }
    const label = (name: 'constant' | 'variable') => (active === name ? (env.edited(k) ? C.edited : C.textOn) : C.text)
    const n = 0.62
    return (
        <svg viewBox="0 0 320 100" className="w-full" aria-hidden>
            <Hot env={env} k={k}>
                {(on) => (
                    <>
                        <rect width={320} height={100} fill="transparent" />
                        <line x1={X0} y1={Y0} x2={X1 + 8} y2={Y0} className={C.axis} strokeWidth={1} />
                        <line x1={X0} y1={Y0} x2={X0} y2={Y1 - 12} className={C.axis} strokeWidth={1} />
                        <text x={X0 - 6} y={Y1 - 8} fontSize={9} textAnchor="end" className={C.text}>
                            M
                        </text>
                        <text x={X1 + 8} y={Y0 + 12} fontSize={9} textAnchor="end" className={C.text}>
                            n
                        </text>
                        <line x1={X0} y1={Y1} x2={X1} y2={Y1} strokeLinecap="round" {...stroke('constant', on)} />
                        <path d={quad} fill="none" strokeLinecap="round" {...stroke('variable', on)} />
                        <text x={X0 + 6} y={Y1 - 5} fontSize={9.5} className={label('constant')}>
                            {t('commissioning.d.ct.curve.constant')}
                        </text>
                        <text x={X0 + n * (X1 - X0) + 6} y={Y0 - n * n * (Y0 - Y1) + 12} fontSize={9.5} className={label('variable')}>
                            {t('commissioning.d.ct.curve.variable')}
                        </text>
                    </>
                )}
            </Hot>
        </svg>
    )
}

// =============================================================================
// ЗАЩИТЫ И АВТОСБРОС
// =============================================================================

type ProtectionDiagram = Extract<CommissioningDiagram, { kind: 'protection' }>
type ProtectionItem = NonNullable<ProtectionDiagram['items']>[number]

/** Строка защиты: не прочитано, не действует или действует. Текст — значение (у digits — разряда), при тайм-ауте — с временем. */
function protectionState(env: DiagramEnv, item: ProtectionItem): { state: 'unknown' | 'off' | 'on'; text: string } {
    const p = env.param(item.key)
    const v = env.valueOf(item.key)
    if (!p || v === undefined) return { state: 'unknown', text: '—' }
    let value = v
    let text = formatValue(p, v, env.locale).text
    if (item.digit !== undefined && p.valueType === 'digits') {
        value = Math.floor(v / p.radix ** item.digit) % p.radix
        const label = p.digits.find((s) => s.position === item.digit)?.values[String(value)]
        text = label ? localize(label, env.locale) : String(value)
    }
    // выключена значением — видно чем («Игнорировать», «Продолжение работы»); две строки одного параметра различимы
    if (item.off?.includes(value)) return { state: 'off', text }
    const timeout = item.timeout ? env.valueOf(item.timeout) : undefined
    if (timeout === 0) return { state: 'off', text: env.t('commissioning.d.pr.off') }
    if (item.timeout && timeout !== undefined) text = env.t('commissioning.d.pr.after', { reaction: text, time: shownValue(env, item.timeout) })
    return { state: 'on', text }
}

function Protections({ d, env }: { d: ProtectionDiagram; env: DiagramEnv }) {
    const { t } = env
    const items = (d.items ?? []).filter((item) => shownWhen(env, item.when))
    return (
        <Card title={t('commissioning.d.protection')}>
            <div className="space-y-3">
                {items.length > 0 && (
                    <div className="overflow-hidden rounded-md border">
                        {items.map((item, i) => {
                            const s = protectionState(env, item)
                            const edited = env.edited(item.key) || (item.timeout !== undefined && env.edited(item.timeout))
                            const { className, ...hot } = hotProps(env, item.key)
                            return (
                                <div key={i} {...hot} className={cn(className, 'flex items-start gap-2 rounded-none border-b px-2 py-1.5 last:border-b-0')}>
                                    <span
                                        className={cn(
                                            'mt-1 h-2.5 w-2.5 shrink-0 rounded-full',
                                            s.state === 'on' ? 'bg-status-online' : s.state === 'off' ? 'bg-muted-foreground/40' : 'border border-muted-foreground/50'
                                        )}
                                    />
                                    {/* значение под названием целиком: тексты разрядов длинные, по ним различаются строки одного параметра */}
                                    <div className="min-w-0">
                                        <div className="text-xs text-foreground">{t(`commissioning.d.pr.${item.what}`)}</div>
                                        <div
                                            className={cn(
                                                'text-[11px] leading-snug',
                                                edited ? 'text-status-warning' : s.state === 'off' ? 'text-muted-foreground/60' : 'text-muted-foreground'
                                            )}
                                        >
                                            {s.text}
                                        </div>
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                )}
                {d.reset && <Reset r={d.reset} env={env} />}
            </div>
        </Card>
    )
}

/** Автосброс: авария → попытки через паузу → ручной сброс. Только «да/нет» без счётчика — попытки до предела времени. */
function Reset({ r, env }: { r: NonNullable<ProtectionDiagram['reset']>; env: DiagramEnv }) {
    const { t } = env
    const count = r.count ? env.valueOf(r.count) : undefined
    const enableValue = r.enable ? env.valueOf(r.enable.key) : undefined
    const enabled = r.enable && enableValue !== undefined ? r.enable.on.includes(enableValue) : undefined
    // null — попытки без счёта (до предела времени), undefined — ещё не прочитано
    const attempts = enabled === false ? 0 : count !== undefined ? Math.max(0, Math.round(count)) : enabled ? null : undefined
    const countKey = r.count ?? r.enable?.key
    const labels =
        attempts === null ? ['1', '2', '3'] : !attempts ? [] : attempts <= 5 ? Array.from({ length: attempts }, (_, i) => String(i + 1)) : ['1', '2', '3', '…', String(attempts)]

    const X0 = 22
    const XE = 248
    const step = (XE - 16 - X0) / (labels.length + (attempts === null ? 1.5 : 1))
    const xs = labels.map((_, i) => X0 + (i + 1) * step)

    let caption: ReactNode
    if (attempts === undefined) caption = t('commissioning.d.notRead')
    else if (attempts === 0) caption = t('commissioning.d.rs.off')
    else {
        caption = (
            <>
                {attempts === null
                    ? t('commissioning.d.rs.limit', { limit: shownValue(env, r.limit) })
                    : t('commissioning.d.rs.count', { count: attempts, interval: shownValue(env, r.interval) })}
                <span className="mt-1 block text-status-warning">{t('commissioning.d.rs.restart')}</span>
            </>
        )
    }

    return (
        <div>
            <div className="mb-1 text-2xs font-medium text-muted-foreground">{t('commissioning.d.rs.title')}</div>
            <svg viewBox="0 0 320 60" className="w-full" aria-hidden>
                <line x1={X0} y1={32} x2={XE} y2={32} className={C.axis} strokeWidth={1} />
                <path d={`M ${X0} 21 L ${X0 + 8} 35 L ${X0 - 8} 35 Z`} className={C.error} />
                <text x={X0} y={50} fontSize={9} textAnchor="middle" className={C.text}>
                    {t('commissioning.d.rs.fault')}
                </text>
                {xs.length > 0 && r.interval && (
                    <Hot env={env} k={r.interval}>
                        {(on) => (
                            <text x={(X0 + xs[0]) / 2} y={24} fontSize={9} textAnchor="middle" className={valueClass(env, r.interval, on)}>
                                {shownValue(env, r.interval)}
                            </text>
                        )}
                    </Hot>
                )}
                <Hot env={env} k={countKey}>
                    {(on) => (
                        <g>
                            {labels.map((label, i) =>
                                label === '…' ? (
                                    <text key={i} x={xs[i]} y={32} fontSize={11} textAnchor="middle" dominantBaseline="central" className={C.text}>
                                        …
                                    </text>
                                ) : (
                                    <g key={i}>
                                        <circle cx={xs[i]} cy={32} r={8} className={cn('fill-card', on ? C.lineOn : C.line)} strokeWidth={1.4} />
                                        <text x={xs[i]} y={32} fontSize={8.5} textAnchor="middle" dominantBaseline="central" className={valueClass(env, countKey, on)}>
                                            {label}
                                        </text>
                                    </g>
                                )
                            )}
                            {attempts === null && (
                                <text x={xs[xs.length - 1] + step * 0.8} y={32} fontSize={11} textAnchor="middle" dominantBaseline="central" className={C.text}>
                                    …
                                </text>
                            )}
                        </g>
                    )}
                </Hot>
                <Hot env={env} k={attempts === null ? r.limit : undefined}>
                    {(on) => (
                        <>
                            {attempts === null && r.limit && (
                                <text x={XE + 66} y={14} fontSize={9} textAnchor="end" className={valueClass(env, r.limit, on)}>
                                    {shownValue(env, r.limit)}
                                </text>
                            )}
                            <rect x={XE} y={22} width={66} height={20} rx={4} className="fill-card stroke-status-error" strokeWidth={1.2} />
                            <text x={XE + 33} y={32} fontSize={9} textAnchor="middle" dominantBaseline="central" className={C.textOn}>
                                {t('commissioning.d.rs.manual')}
                            </text>
                        </>
                    )}
                </Hot>
            </svg>
            <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{caption}</p>
        </div>
    )
}

// =============================================================================
// ЛИНИЯ RS-485
// =============================================================================

type LinkDiagram = Extract<CommissioningDiagram, { kind: 'link' }>

/** Настройки линии ПЧ по значениям параметров скорости и формата (linkValues профиля). */
function driveSerial(env: DiagramEnv, d: LinkDiagram): Partial<SerialFormat> {
    const out: Partial<SerialFormat> = {}
    for (const key of [d.baudRate, d.format]) {
        const v = key ? env.valueOf(key) : undefined
        const patch = key && v !== undefined ? env.param(key)?.linkValues?.[String(v)] : undefined
        if (patch) Object.assign(out, patch)
    }
    return out
}

/** «8E1» */
function frameText(f: Partial<SerialFormat>): string | null {
    return f.dataBits !== undefined && f.parity !== undefined && f.stopBits !== undefined ? `${f.dataBits}${f.parity[0].toUpperCase()}${f.stopBits}` : null
}

function lineText(f: Partial<SerialFormat>): string {
    return [f.baudRate, frameText(f)].filter((s) => s !== undefined && s !== null).join(' ')
}

function Link({ d, env }: { d: LinkDiagram; env: DiagramEnv }) {
    const { t } = env
    const drive = driveSerial(env, d)
    const address = env.valueOf(d.address)
    const project = env.line?.serial
    const slaveId = env.line?.slaveId
    const baudDiff = project !== undefined && drive.baudRate !== undefined && drive.baudRate !== project.baudRate
    const frameDiff = project !== undefined && frameText(drive) !== null && frameText(drive) !== frameText(project)
    const addressDiff = address !== undefined && slaveId !== undefined && address !== slaveId
    const timeout = d.timeout ? env.valueOf(d.timeout) : undefined
    const [plus, minus] = d.terminals ?? ['A', 'B']
    const textClass = (key: string | undefined, diff: boolean, on: boolean) => (key && env.edited(key) ? C.edited : diff ? C.error : on ? C.textOn : C.text)
    const withAddress = (line: string, n: number | undefined) =>
        [line, n !== undefined ? t('commissioning.d.ln.address', { n }) : ''].filter((s) => s !== '').join(', ')

    // шина: два провода, слева мастер, к ПЧ — отвод, справа — остальные устройства (пунктир)
    const A = 92
    const B = 104
    return (
        <Card
            title={t('commissioning.d.link')}
            caption={
                <>
                    {t('commissioning.d.ln.hint')}
                    {d.timeout && timeout !== undefined && (
                        <span className="mt-1 block">
                            {timeout === 0 ? t('commissioning.d.ln.noTimeout') : t('commissioning.d.ln.timeout', { time: shownValue(env, d.timeout) })}
                        </span>
                    )}
                    {project && (baudDiff || frameDiff || addressDiff) && (
                        <span className="mt-1 block text-status-warning">
                            {t('commissioning.d.ln.mismatch', {
                                drive: withAddress(lineText({ ...project, ...drive }), address),
                                project: withAddress(lineText(project), slaveId),
                            })}
                            {(baudDiff || frameDiff) && ` ${t('commissioning.d.ln.port')}`}
                            {/* адрес в проекте меняется сам, только если у параметра роль адреса Modbus */}
                            {addressDiff &&
                                ` ${t(env.param(d.address)?.connectionRole === 'modbus.slaveId' ? 'commissioning.d.ln.autoAddress' : 'commissioning.d.ln.manualAddress')}`}
                        </span>
                    )}
                </>
            }
        >
            <svg viewBox="0 0 320 134" className="w-full" aria-hidden>
                {/* мастер и порт проекта */}
                <rect x={6} y={6} width={84} height={38} rx={6} className="fill-card stroke-muted-foreground" strokeWidth={1.2} />
                <text x={48} y={19} fontSize={10} textAnchor="middle" dominantBaseline="central" className={C.textOn}>
                    {t('commissioning.d.ln.master')}
                </text>
                <text x={48} y={33} fontSize={8.5} textAnchor="middle" dominantBaseline="central" className={C.text}>
                    {env.line?.port ?? '—'}
                </text>
                {project && (
                    <text x={48} y={60} fontSize={9} textAnchor="middle" className={C.text}>
                        {lineText(project)}
                    </text>
                )}
                <line x1={20} y1={44} x2={20} y2={A} className={C.axis} strokeWidth={1.2} />
                <line x1={80} y1={44} x2={80} y2={B} className={C.axis} strokeWidth={1.2} />

                {/* ПЧ: адрес, скорость и формат из параметров */}
                <rect x={158} y={6} width={116} height={52} rx={8} className="fill-card stroke-muted-foreground" strokeWidth={1.5} />
                <text x={216} y={17} fontSize={9} textAnchor="middle" dominantBaseline="central" className={C.text}>
                    {t('commissioning.d.src.drive')}
                </text>
                <Hot env={env} k={d.address}>
                    {(on) => (
                        <text x={216} y={32} fontSize={12} textAnchor="middle" dominantBaseline="central" className={textClass(d.address, addressDiff, on)}>
                            {t('commissioning.d.ln.address', { n: address !== undefined ? address : '—' })}
                        </text>
                    )}
                </Hot>
                {d.baudRate && (
                    <Hot env={env} k={d.baudRate}>
                        {(on) => (
                            <text x={d.format ? 212 : 216} y={48} fontSize={9.5} textAnchor={d.format ? 'end' : 'middle'} dominantBaseline="central" className={textClass(d.baudRate, baudDiff, on)}>
                                {drive.baudRate ?? shownValue(env, d.baudRate)}
                            </text>
                        )}
                    </Hot>
                )}
                {d.format && (
                    <Hot env={env} k={d.format}>
                        {(on) => (
                            <text x={d.baudRate ? 220 : 216} y={48} fontSize={9.5} textAnchor={d.baudRate ? 'start' : 'middle'} dominantBaseline="central" className={textClass(d.format, frameDiff, on)}>
                                {frameText(drive) ?? shownValue(env, d.format)}
                            </text>
                        )}
                    </Hot>
                )}
                <line x1={190} y1={58} x2={190} y2={A} className={C.axis} strokeWidth={1.2} />
                <line x1={242} y1={58} x2={242} y2={B} className={C.axis} strokeWidth={1.2} />
                <text x={194} y={74} fontSize={8.5} className={C.textOn}>
                    {plus}
                </text>
                <text x={246} y={74} fontSize={8.5} className={C.textOn}>
                    {minus}
                </text>

                {/* провода линии и терминаторы на концах */}
                {[A, B].map((y) => (
                    <g key={y}>
                        <line x1={12} y1={y} x2={274} y2={y} className={C.line} strokeWidth={2} />
                        <line x1={274} y1={y} x2={308} y2={y} className={C.line} strokeWidth={2} strokeDasharray="4 4" />
                    </g>
                ))}
                {[12, 308].map((x) => (
                    <g key={x}>
                        <line x1={x} y1={A} x2={x} y2={B} className={C.axis} strokeWidth={1.2} />
                        <rect x={x - 3} y={A + 2} width={6} height={B - A - 4} className="fill-card stroke-status-warning" strokeWidth={1.2} />
                    </g>
                ))}
                <text x={6} y={118} fontSize={8.5} className={C.text}>
                    120 Ω
                </text>
                <text x={314} y={118} fontSize={8.5} textAnchor="end" className={C.text}>
                    120 Ω
                </text>
                <text x={314} y={129} fontSize={8} textAnchor="end" className={C.text}>
                    {t('commissioning.d.ln.last')}
                </text>
            </svg>
        </Card>
    )
}
