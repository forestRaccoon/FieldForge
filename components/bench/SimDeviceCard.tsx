'use client'

import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { BenchSimDevice, EnumParameter, ParameterValue, Profile, ProfileParameter } from '@core/models'
import { asSingleDigitEnum, localize } from '@core/values'
import { catalogApi } from '@lib/api'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { SearchInput } from '@components/ui/search-input'
import { Tip } from '@components/ui/tip'
import { EnumEditor, InlineEditor } from '@components/device/ParameterCell'
import { NumberField } from './PollCard'

interface SimDeviceCardProps {
    device: BenchSimDevice
    /** Параметры наблюдения с сервера; null — значение не декодируется. */
    values: Record<string, ParameterValue | null> | undefined
    onChange: (next: BenchSimDevice) => void
    onRemove: () => void
    onSetParameter: (key: string, value: ParameterValue) => void
}

/** Имитатор по профилю: адрес, модель, «работа» и «авария», параметры наблюдения (щелчок — своё значение). */
export function SimDeviceCard({ device, values, onChange, onRemove, onSetParameter }: SimDeviceCardProps) {
    const { t, locale } = useTranslation()
    const [profile, setProfile] = useState<Profile | null | undefined>(undefined)
    const [query, setQuery] = useState('')

    useEffect(() => {
        let alive = true
        setProfile(undefined)
        catalogApi.profile(device.profile).then(
            (r) => alive && setProfile(r.profile),
            () => alive && setProfile(null)
        )
        return () => {
            alive = false
        }
    }, [device.profile])

    const status = profile?.status
    // Сначала то, что меняют переключатели (статус и код аварии), дальше — как в профиле
    const statusKeys = new Set([status?.source, status?.fault?.source, status?.fault?.code])
    const all = (profile?.monitoring.parameters ?? []).filter((p) => values && p.key in values)
    const ordered = [...all.filter((p) => statusKeys.has(p.key)), ...all.filter((p) => !statusKeys.has(p.key))]
    const q = query.trim().toLocaleLowerCase()
    const params = q ? ordered.filter((p) => localize(p.name, locale).toLocaleLowerCase().includes(q) || p.key.includes(q)) : ordered

    return (
        <section className="flex min-w-0 flex-col rounded-lg border bg-card">
            <div className="flex flex-wrap items-end gap-2 border-b px-3 py-2">
                <NumberField
                    label={t('bench.poll.unit')}
                    hint={t('bench.poll.unitHint')}
                    value={device.unit}
                    min={1}
                    max={247}
                    width="w-12"
                    onCommit={(unit) => onChange({ ...device, unit })}
                />
                <div className="mb-1 min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{profile ? `${profile.vendor} ${profile.model}` : device.profile}</div>
                    {profile && <div className="text-2xs text-muted-foreground">v{profile.version}</div>}
                </div>
                <div className="mb-0.5 flex items-center gap-1">
                    {status && (
                        <StateToggle tone="online" pressed={device.running} onClick={() => onChange({ ...device, running: !device.running })}>
                            {t('bench.device.running')}
                        </StateToggle>
                    )}
                    {status?.fault && (
                        <StateToggle tone="error" pressed={device.fault} onClick={() => onChange({ ...device, fault: !device.fault })}>
                            {t('bench.device.fault')}
                        </StateToggle>
                    )}
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t('bench.device.remove')}
                        onClick={onRemove}
                        className="group/tip relative h-7 w-7 text-muted-foreground"
                    >
                        <Trash2 className="h-4 w-4" />
                        <Tip label={t('bench.device.remove')} />
                    </Button>
                </div>
            </div>

            {profile === null ? (
                <p className="px-3 py-4 text-sm text-status-error">{t('bench.device.noProfile', { key: device.profile })}</p>
            ) : profile === undefined ? (
                <p className="px-3 py-4 text-sm text-muted-foreground">{t('common.loading')}</p>
            ) : all.length === 0 ? (
                <p className="px-3 py-4 text-sm text-muted-foreground">{t('bench.device.noMonitoring')}</p>
            ) : (
                <>
                    {all.length > 8 && (
                        <div className="border-b px-3 py-2">
                            <SearchInput
                                value={query}
                                onChange={setQuery}
                                placeholder={t('bench.device.search')}
                                counter={t('bench.device.found', { n: params.length, total: all.length })}
                            />
                        </div>
                    )}
                    <dl className="max-h-80 divide-y overflow-y-auto text-sm">
                        {params.map((p) => (
                            <div key={p.key} className="flex min-h-9 items-center gap-3 px-3">
                                <dt className="min-w-0 flex-1 truncate text-muted-foreground" title={localize(p.name, locale)}>
                                    {localize(p.name, locale)}
                                </dt>
                                <dd className="flex w-44 shrink-0 items-center justify-end">
                                    <ValueEditor parameter={p} value={values?.[p.key] ?? undefined} onCommit={(v) => onSetParameter(p.key, v)} />
                                </dd>
                            </div>
                        ))}
                    </dl>
                </>
            )}
        </section>
    )
}

/** Редакторы окна параметров: список, один разряд — тоже списком, остальное — поле по щелчку. */
function ValueEditor({ parameter: p, value, onCommit }: { parameter: ProfileParameter; value: ParameterValue | undefined; onCommit: (v: ParameterValue) => void }) {
    const single = p.valueType === 'digits' ? asSingleDigitEnum(p) : null
    if (p.valueType === 'enum' || single) return <EnumEditor parameter={single ?? (p as EnumParameter)} value={value} editable onCommit={onCommit} />
    return <InlineEditor parameter={p} value={value} editable onCommit={onCommit} />
}

export function StateToggle({ tone, pressed, onClick, children }: { tone: 'online' | 'error'; pressed: boolean; onClick: () => void; children: React.ReactNode }) {
    return (
        <button
            type="button"
            aria-pressed={pressed}
            onClick={onClick}
            className={cn(
                'flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70',
                pressed
                    ? tone === 'online'
                        ? 'border-status-online/50 bg-status-online/15 text-status-online'
                        : 'border-status-error/50 bg-status-error/15 text-status-error'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
            )}
        >
            <span className={cn('h-1.5 w-1.5 rounded-full', pressed ? (tone === 'online' ? 'bg-status-online' : 'bg-status-error') : 'bg-status-disabled')} />
            {children}
        </button>
    )
}
