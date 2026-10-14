'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, Loader2, Search } from 'lucide-react'
import { toast } from 'sonner'
import { PROTOCOL_INFO, type Localized, type Protocol } from '@core/models'
import { localize } from '@core/values'
import { catalogApi, runtimeApi, type CatalogEntry } from '@lib/api'
import { confirmAction, useDevice, useDeviceProtocol, useProjectStore } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'

interface Option {
    key: string
    code: string
    vendor: string
    model: string
    type: Localized
    version: string
    protocols: Protocol[]
    supported: boolean
}

interface AssignProfileDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    deviceId: string
    /** Профили, подошедшие при опознании: показываются первыми. */
    candidates?: string[]
}

export function AssignProfileDialog({ open, onOpenChange, deviceId, candidates }: AssignProfileDialogProps) {
    const { t, locale } = useTranslation()
    const showError = useErrorToast()
    const device = useDevice(deviceId)
    // Профиль должен поддерживать протокол, по которому устройство подключено
    const kind = useDeviceProtocol(deviceId)

    const [entries, setEntries] = useState<CatalogEntry[]>([])
    const [loading, setLoading] = useState(false)
    const [query, setQuery] = useState('')
    const [selected, setSelected] = useState<string | null>(null)
    const [showUnsupported, setShowUnsupported] = useState(false)
    const [busy, setBusy] = useState(false)

    const wasOpen = useRef(false)
    useEffect(() => {
        if (open && !wasOpen.current) {
            setQuery('')
            setShowUnsupported(false)
            setSelected(candidates?.[0] ?? device?.profileRef ?? null)
            setLoading(true)
            catalogApi
                .profiles()
                .then((data) => setEntries(data.entries))
                .catch((e) => showError(e))
                .finally(() => setLoading(false))
        }
        wasOpen.current = open
    }, [open, candidates, device?.profileRef, showError])

    const options = useMemo<Option[]>(() => {
        if (!kind) return []
        return entries.flatMap((e) =>
            e.versions.map((v) => ({
                key: v.key,
                code: e.code,
                vendor: e.vendor,
                model: e.model,
                type: e.type,
                version: v.version,
                protocols: v.protocols,
                supported: v.protocols.includes(kind),
            }))
        )
    }, [entries, kind])

    const candidateSet = useMemo(() => new Set(candidates ?? []), [candidates])

    const { top, rest, hiddenCount } = useMemo(() => {
        const q = query.trim().toLowerCase()
        const match = (o: Option) =>
            !q || [o.vendor, o.model, o.code, o.key].some((s) => s.toLowerCase().includes(q))
        const matched = options.filter(match)
        const visible = matched.filter((o) => o.supported || showUnsupported || o.key === device?.profileRef)
        return {
            top: visible.filter((o) => candidateSet.has(o.key)),
            rest: visible.filter((o) => !candidateSet.has(o.key)),
            hiddenCount: matched.length - visible.length,
        }
    }, [options, query, showUnsupported, candidateSet, device?.profileRef])

    if (!device || !kind) return null
    const protocol = PROTOCOL_INFO[kind].label
    const current = device.profileRef

    async function assign(key: string | null) {
        setBusy(true)
        try {
            const { project } = await runtimeApi.assignProfile(deviceId, key)
            useProjectStore.getState().applyProject(project)
            const option = options.find((o) => o.key === key)
            toast.success(key ? t('assign.done', { name: option ? `${option.vendor} ${option.model}` : key }) : t('assign.removed'))
            onOpenChange(false)
        } catch (e) {
            showError(e)
        } finally {
            setBusy(false)
        }
    }

    async function unassign() {
        const ok = await confirmAction({
            title: t('assign.unassign'),
            description: t('assign.unassignConfirm'),
            confirmText: t('assign.unassign'),
            destructive: true,
        })
        if (ok) await assign(null)
    }

    const renderOption = (o: Option) => {
        const active = o.key === selected
        return (
            <button
                key={o.key}
                type="button"
                disabled={!o.supported}
                onClick={() => setSelected(o.key)}
                onDoubleClick={() => o.supported && void assign(o.key)}
                className={cn(
                    'flex w-full items-center gap-3 px-3 py-2 text-left transition-colors',
                    active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/50',
                    !o.supported && 'cursor-not-allowed opacity-50'
                )}
            >
                <span
                    className={cn(
                        'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                        active ? 'border-primary bg-primary' : 'border-muted-foreground'
                    )}
                >
                    {active && <Check className="h-3 w-3 text-primary-foreground" />}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">
                            {o.vendor} {o.model}
                        </span>
                        <span className="shrink-0 font-mono text-xs text-muted-foreground">v{o.version}</span>
                        {o.key === current && (
                            <span className="shrink-0 rounded bg-primary/15 px-1.5 text-[10px] text-primary">
                                {t('assign.current')}
                            </span>
                        )}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                        {localize(o.type, locale)} · {o.protocols.map((p) => PROTOCOL_INFO[p].label).join(', ')}
                    </span>
                    {!o.supported && (
                        <span className="block text-xs text-status-warning">{t('assign.unsupported', { protocol })}</span>
                    )}
                </span>
            </button>
        )
    }

    return (
        <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
            <DialogContent className="flex max-h-[85vh] flex-col overflow-hidden sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>{t('assign.title')}</DialogTitle>
                    <DialogDescription>{t('assign.text', { protocol })}</DialogDescription>
                </DialogHeader>

                <div className="relative shrink-0">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        autoFocus
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={t('assign.search')}
                        className="pl-9"
                    />
                </div>

                <div className="min-h-[220px] flex-1 overflow-y-auto rounded-md border">
                    {loading ? (
                        <div className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            {t('app.loading')}
                        </div>
                    ) : options.length === 0 ? (
                        <div className="p-8 text-center text-sm text-muted-foreground">{t('assign.empty')}</div>
                    ) : top.length === 0 && rest.length === 0 ? (
                        <div className="p-8 text-center text-sm text-muted-foreground">{t('assign.noMatches')}</div>
                    ) : (
                        <>
                            {top.length > 0 && (
                                <>
                                    <div className="sticky top-0 border-b bg-muted/80 px-3 py-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground backdrop-blur">
                                        {t('assign.candidates')}
                                    </div>
                                    <div className="divide-y">{top.map(renderOption)}</div>
                                </>
                            )}
                            {rest.length > 0 && (
                                <>
                                    {top.length > 0 && (
                                        <div className="sticky top-0 border-y bg-muted/80 px-3 py-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground backdrop-blur">
                                            {t('assign.all')}
                                        </div>
                                    )}
                                    <div className="divide-y">{rest.map(renderOption)}</div>
                                </>
                            )}
                        </>
                    )}
                </div>

                {(hiddenCount > 0 || showUnsupported) && (
                    <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                        <input
                            type="checkbox"
                            className="h-3.5 w-3.5"
                            checked={showUnsupported}
                            onChange={(e) => setShowUnsupported(e.target.checked)}
                        />
                        {t('assign.showUnsupported')}
                        {!showUnsupported && ` (${hiddenCount})`}
                    </label>
                )}

                {current && selected !== current && (
                    <div className="flex shrink-0 gap-2 rounded-md border border-status-warning/40 bg-status-warning/10 p-2 text-xs">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-status-warning" />
                        {t('assign.resetWarning')}
                    </div>
                )}

                <DialogFooter className="shrink-0 gap-2 sm:gap-0">
                    {current && (
                        <Button
                            variant="ghost"
                            className="text-destructive hover:text-destructive sm:mr-auto"
                            onClick={() => void unassign()}
                            disabled={busy}
                        >
                            {t('assign.unassign')}
                        </Button>
                    )}
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                        {t('common.cancel')}
                    </Button>
                    <Button
                        onClick={() => selected && void assign(selected)}
                        disabled={busy || !selected || selected === current}
                    >
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        {t('assign.assign')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}