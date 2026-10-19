'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ClipboardCopy, Loader2, Play, RotateCcw, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import {
    ADDRESS_FIELDS,
    PROTOCOL_INFO,
    SECTION_NAMES,
    formatParameterAddress,
    getProtocolFamily,
    type EnvironmentKind,
    type Profile,
    type ProfileParameter,
} from '@core/models'
import type { ProfileCheckItem, ProfileCheckProgress } from '@core/runtime/profileCheck'
import { formatValue, localize } from '@core/values'
import { catalogApi, isAbortError } from '@lib/api'
import { useErrorToast, useSystemResources } from '@lib/hooks'
import { describeError, describeValueIssue } from '@lib/i18n/errors'
import { cn } from '@lib/utils'
import { useTranslation, type TranslationKey } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@components/ui/tabs'
import { FormField } from '@components/setup/FormField'
import { LinkFields } from '@components/setup/LinkFields'
import { addressFieldLabel, valuesToAddress } from '@components/setup/address-form'
import {
    autoFillLink,
    buildEnvironmentInput,
    createDraft,
    validateDraft,
    type EnvironmentDraft,
} from '@components/setup/environment-form'

interface ProfileCheckDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    code: string
    versions: string[]
}

type Phase =
    | { kind: 'form' }
    | { kind: 'running'; progress: ProfileCheckProgress | null }
    | { kind: 'done'; items: ProfileCheckItem[]; cancelled: boolean }

type Filter = 'invalid' | 'unread' | 'all'

const NO_FIELDS: (typeof ADDRESS_FIELDS)[EnvironmentKind] = []

const FILTER_LABEL: Record<Filter, TranslationKey> = {
    invalid: 'check.filter.invalid',
    unread: 'check.filter.unread',
    all: 'check.filter.all',
}

/** Черновик линии под протокол: формат последовательной линии и адрес — из defaults профиля. */
function draftFor(profile: Profile, kind: EnvironmentKind): EnvironmentDraft {
    const draft = createDraft(kind)
    const rtu = profile.defaults.modbus?.rtu
    if (kind === 'modbus-rtu' && rtu && draft.link.type === 'serial') draft.link = { ...draft.link, ...rtu }
    return draft
}

function addressDefaults(profile: Profile, kind: EnvironmentKind): Record<string, string> {
    const slave = String(profile.defaults.modbus?.slaveId ?? 1)
    if (kind === 'modbus-rtu') return { slaveId: slave }
    if (kind === 'modbus-tcp') return { host: '', unitId: slave, port: '' }
    return {}
}

/**
 * Проверка профиля на приводе прямо из каталога, без проекта: выбрать версию и способ связи, прочитать все
 * параметры и увидеть, какие значения не подходят под профиль (шаг, диапазон, список, разряды) или не читаются.
 */
export function ProfileCheckDialog({ open, onOpenChange, code, versions }: ProfileCheckDialogProps) {
    const { t, locale } = useTranslation()
    const showError = useErrorToast()
    const resources = useSystemResources(open)

    const [version, setVersion] = useState(versions[0] ?? '')
    const [profile, setProfile] = useState<Profile | null>(null)
    const [kind, setKind] = useState<EnvironmentKind | null>(null)
    const [draft, setDraft] = useState<EnvironmentDraft | null>(null)
    const [address, setAddress] = useState<Record<string, string>>({})
    const [submitted, setSubmitted] = useState(false)
    const [phase, setPhase] = useState<Phase>({ kind: 'form' })
    const [filter, setFilter] = useState<Filter>('invalid')
    const abort = useRef<AbortController | null>(null)

    useEffect(() => {
        if (open) setVersion((v) => (versions.includes(v) ? v : versions[0] ?? ''))
    }, [open, versions])

    // Профиль выбранной версии; протокол — первый реализованный из профиля
    useEffect(() => {
        if (!open || !version) return
        let cancelled = false
        setProfile(null)
        catalogApi
            .profile(`${code}@${version}`)
            .then(({ profile: p }) => {
                if (cancelled) return
                setProfile(p)
                setPhase({ kind: 'form' })
                setSubmitted(false)
            })
            .catch(showError)
        return () => {
            cancelled = true
        }
    }, [open, code, version, showError])

    const kinds = useMemo(() => {
        if (!profile) return []
        const available = new Set(resources.protocols.filter((p) => p.available).map((p) => p.kind))
        return profile.protocols.filter((k) => available.has(k))
    }, [profile, resources.protocols])

    useEffect(() => {
        if (!profile || kinds.length === 0) return
        setKind((k) => (k && kinds.includes(k) ? k : kinds[0]))
    }, [profile, kinds])

    useEffect(() => {
        if (!profile || !kind) return
        setDraft(draftFor(profile, kind))
        setAddress(addressDefaults(profile, kind))
    }, [profile, kind])

    // Порт или сетевой интерфейс подставляется сам, если не выбран
    useEffect(() => {
        setDraft((d) => (d ? autoFillLink(d, resources.ports, resources.interfaces) : d))
    }, [resources.ports, resources.interfaces, kind])

    // Закрытие окна отменяет проверку
    useEffect(() => {
        if (!open) abort.current?.abort()
    }, [open])

    const fields = kind ? ADDRESS_FIELDS[kind] : NO_FIELDS
    const parsedAddress = useMemo(() => valuesToAddress(fields, address, t), [fields, address, t])
    const linkErrors = useMemo(() => (draft ? validateDraft(draft, t) : {}), [draft, t])
    const formErrors = submitted ? { ...linkErrors, ...parsedAddress.errors } : {}

    const byKey = useMemo(() => {
        const m = new Map<string, ProfileParameter>()
        if (profile) for (const s of SECTION_NAMES) for (const p of profile[s].parameters) m.set(p.key, p)
        return m
    }, [profile])

    async function start() {
        if (!profile || !draft || !kind) return
        setSubmitted(true)
        const linkHasErrors = Object.keys(linkErrors).some((k) => k.startsWith('link'))
        if (linkHasErrors || Object.keys(parsedAddress.errors).length > 0) return

        const controller = new AbortController()
        abort.current = controller
        setPhase({ kind: 'running', progress: null })
        let finished = false
        try {
            await catalogApi.checkProfile(
                `${profile.code}@${profile.version}`,
                { environment: buildEnvironmentInput(draft), address: parsedAddress.address },
                (event) => {
                    if (event.type === 'progress') setPhase({ kind: 'running', progress: event.progress })
                    else if (event.type === 'done') {
                        finished = true
                        setFilter(event.items.some((i) => i.status === 'invalid') ? 'invalid' : event.items.some((i) => i.status === 'unread') ? 'unread' : 'all')
                        setPhase({ kind: 'done', items: event.items, cancelled: event.cancelled })
                    } else {
                        finished = true
                        showError(event.error)
                        setPhase({ kind: 'form' })
                    }
                },
                controller.signal
            )
            if (!finished) setPhase({ kind: 'form' })
        } catch (e) {
            if (!isAbortError(e)) showError(e)
            setPhase({ kind: 'form' })
        } finally {
            abort.current = null
        }
    }

    const items = phase.kind === 'done' ? phase.items : []
    const counts = {
        ok: items.filter((i) => i.status === 'ok').length,
        invalid: items.filter((i) => i.status === 'invalid').length,
        unread: items.filter((i) => i.status === 'unread').length,
    }
    const shown = items.filter((i) => filter === 'all' || i.status === filter)
    const family = kind ? getProtocolFamily(kind) : 'modbus'

    const nameOf = (key: string) => {
        const p = byKey.get(key)
        return p ? localize(p.name, locale) : key
    }
    const valueOf = (item: ProfileCheckItem) => {
        const p = byKey.get(item.key)
        if (item.value === undefined) return '—'
        return p ? formatValue(p, item.value, locale).text : String(item.value)
    }
    const problemOf = (item: ProfileCheckItem) =>
        item.status === 'invalid' && item.issue
            ? describeValueIssue(item.issue as { code: string; params?: Record<string, string | number> }, t)
            : item.status === 'unread' && item.error
              ? describeError(item.error, t)
              : ''

    function copyReport() {
        const lines = items
            .filter((i) => i.status !== 'ok')
            .map((i) => {
                const p = byKey.get(i.key)
                const addr = p ? formatParameterAddress(p.address, family, 'dec') ?? '' : ''
                return [i.key, addr, nameOf(i.key), String(i.value ?? '—'), problemOf(i)].join('\t')
            })
        const head = `${profile?.vendor} ${profile?.model} v${profile?.version}: ${t('check.summary', counts)}`
        void navigator.clipboard.writeText([head, ...lines].join('\n')).then(() => toast.success(t('check.copied')))
    }

    const running = phase.kind === 'running'
    const progress = phase.kind === 'running' ? phase.progress : null

    return (
        <Dialog open={open} onOpenChange={(v) => !running && onOpenChange(v)}>
            <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-4xl">
                <DialogHeader>
                    <DialogTitle>{t('check.title')}</DialogTitle>
                    <DialogDescription>{t('check.text')}</DialogDescription>
                </DialogHeader>

                {!profile || !draft || !kind ? (
                    kinds.length === 0 && profile ? (
                        <p className="py-4 text-sm text-muted-foreground">{t('check.noProtocol')}</p>
                    ) : (
                        <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            {t('app.loading')}
                        </div>
                    )
                ) : phase.kind !== 'done' ? (
                    <div className="-mx-6 flex-1 space-y-4 overflow-y-auto px-6 py-1">
                        <div className="grid grid-cols-2 gap-3">
                            <FormField label={t('check.version')}>
                                <Select value={version} onValueChange={setVersion} disabled={running}>
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {versions.map((v) => (
                                            <SelectItem key={v} value={v}>
                                                v{v}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </FormField>
                            <FormField label={t('check.protocol')}>
                                <Select value={kind} onValueChange={(v) => setKind(v as EnvironmentKind)} disabled={running}>
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {kinds.map((k) => (
                                            <SelectItem key={k} value={k}>
                                                {PROTOCOL_INFO[k].label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </FormField>
                        </div>

                        <fieldset disabled={running} className="space-y-4">
                            <LinkFields
                                kind={kind}
                                link={draft.link}
                                errors={formErrors}
                                resources={resources}
                                onChange={(link) => setDraft((d) => (d ? { ...d, link } : d))}
                            />
                            <div className="grid grid-cols-2 gap-2">
                                {fields.map((f) => (
                                    <FormField
                                        key={f.name}
                                        label={addressFieldLabel(f.name, t)}
                                        error={formErrors[f.name]}
                                        className={cn(f.type === 'ipv4' && 'col-span-2')}
                                    >
                                        <Input
                                            value={address[f.name] ?? ''}
                                            inputMode={f.type === 'int' ? 'numeric' : 'decimal'}
                                            placeholder={f.optional ? t('canvas.attach.optional') : undefined}
                                            onChange={(e) => setAddress((a) => ({ ...a, [f.name]: e.target.value }))}
                                            className={cn('h-8 font-mono', formErrors[f.name] && 'border-destructive')}
                                        />
                                    </FormField>
                                ))}
                            </div>
                        </fieldset>

                        {running && (
                            <div className="space-y-1.5">
                                <div className="flex justify-between text-xs text-muted-foreground">
                                    <span>{t('check.reading')}</span>
                                    <span className="font-mono">{progress ? `${progress.done} / ${progress.total}` : '…'}</span>
                                </div>
                                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                                    <div
                                        className="h-full rounded-full bg-primary transition-[width]"
                                        style={{ width: `${progress && progress.total > 0 ? (progress.done / progress.total) * 100 : 0}%` }}
                                    />
                                </div>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="flex min-h-0 flex-1 flex-col gap-3">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                            <span className="flex items-center gap-1 text-status-online">
                                <CheckCircle2 className="h-4 w-4" />
                                {t('check.count.ok', { count: counts.ok })}
                            </span>
                            <span className={cn('flex items-center gap-1', counts.invalid > 0 ? 'text-destructive' : 'text-muted-foreground')}>
                                <XCircle className="h-4 w-4" />
                                {t('check.count.invalid', { count: counts.invalid })}
                            </span>
                            <span className={cn('flex items-center gap-1', counts.unread > 0 ? 'text-status-warning' : 'text-muted-foreground')}>
                                <AlertTriangle className="h-4 w-4" />
                                {t('check.count.unread', { count: counts.unread })}
                            </span>
                            {phase.cancelled && <span className="text-xs text-muted-foreground">{t('check.cancelled')}</span>}
                        </div>

                        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
                            <TabsList>
                                {(['invalid', 'unread', 'all'] as const).map((f) => (
                                    <TabsTrigger key={f} value={f}>
                                        {t(FILTER_LABEL[f])}
                                    </TabsTrigger>
                                ))}
                            </TabsList>
                        </Tabs>

                        <div className="min-h-0 flex-1 overflow-auto rounded-md border">
                            {shown.length === 0 ? (
                                <p className="p-4 text-sm text-muted-foreground">
                                    {filter === 'invalid' ? t('check.noneInvalid') : t('check.noneUnread')}
                                </p>
                            ) : (
                                <table className="w-full text-sm">
                                    <thead className="sticky top-0 bg-muted/90 text-left text-[11px] uppercase tracking-wide text-muted-foreground backdrop-blur">
                                        <tr>
                                            <th className="px-3 py-1.5 font-medium">{t('check.col.parameter')}</th>
                                            <th className="px-3 py-1.5 font-medium">{t('check.col.address')}</th>
                                            <th className="px-3 py-1.5 font-medium">{t('check.col.value')}</th>
                                            <th className="px-3 py-1.5 font-medium">{t('check.col.problem')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {shown.map((i) => {
                                            const p = byKey.get(i.key)
                                            return (
                                                <tr key={i.key} className="border-t border-border/40 align-top">
                                                    <td className="px-3 py-1.5">
                                                        <div className="truncate">{nameOf(i.key)}</div>
                                                        <div className="font-mono text-[11px] text-muted-foreground">{i.key}</div>
                                                    </td>
                                                    <td className="whitespace-nowrap px-3 py-1.5 font-mono text-xs text-muted-foreground">
                                                        {p ? formatParameterAddress(p.address, family, 'dec') : ''}
                                                    </td>
                                                    <td className="px-3 py-1.5 font-mono text-xs">{valueOf(i)}</td>
                                                    <td
                                                        className={cn(
                                                            'px-3 py-1.5 text-xs',
                                                            i.status === 'invalid' && 'text-destructive',
                                                            i.status === 'unread' && 'text-status-warning',
                                                            i.status === 'ok' && 'text-status-online'
                                                        )}
                                                    >
                                                        {i.status === 'ok' ? t('check.ok') : problemOf(i)}
                                                    </td>
                                                </tr>
                                            )
                                        })}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    </div>
                )}

                <DialogFooter className="gap-2 sm:gap-0">
                    {phase.kind === 'done' ? (
                        <>
                            <Button variant="outline" onClick={copyReport} disabled={counts.invalid + counts.unread === 0}>
                                <ClipboardCopy className="h-4 w-4" />
                                {t('check.copy')}
                            </Button>
                            <Button variant="outline" onClick={() => setPhase({ kind: 'form' })}>
                                <RotateCcw className="h-4 w-4" />
                                {t('check.again')}
                            </Button>
                            <Button onClick={() => onOpenChange(false)}>{t('common.close')}</Button>
                        </>
                    ) : running ? (
                        <Button variant="outline" onClick={() => abort.current?.abort()}>
                            {t('check.cancel')}
                        </Button>
                    ) : (
                        <>
                            <Button variant="outline" onClick={() => onOpenChange(false)}>
                                {t('common.cancel')}
                            </Button>
                            <Button onClick={() => void start()} disabled={!profile || !draft}>
                                <Play className="h-4 w-4" />
                                {t('check.start')}
                            </Button>
                        </>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
