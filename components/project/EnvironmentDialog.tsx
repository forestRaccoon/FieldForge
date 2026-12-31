'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, AlertTriangle, Loader2, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { PROTOCOL_INFO, describeLink, getLinkResource, type EnvironmentKind } from '@core/models'
import { runtimeApi } from '@lib/api'
import { useEnvironment, useProjectStore } from '@lib/stores'
import { useErrorToast, useSystemResources } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation, type TranslationKey } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Tabs, TabsList, TabsTrigger } from '@components/ui/tabs'
import { LinkFields } from '@components/setup/LinkFields'
import { DetectFormat } from '@components/setup/DetectFormat'
import { SettingsFields } from '@components/setup/SettingsFields'
import {
    PROTOCOL_SETTINGS,
    SCAN_SETTINGS,
    autoFillLink,
    buildEnvironmentInput,
    createDraft,
    draftFromEnvironment,
    getDefaults,
    getErrorTab,
    getUnplacedErrors,
    validateDraft,
    type EnvironmentDraft,
} from '@components/setup/environment-form'

type Tab = 'link' | 'protocol' | 'scan'

const TAB_LABEL: Record<Tab, TranslationKey> = {
    link: 'setup.tab.link',
    protocol: 'setup.tab.protocol',
    scan: 'setup.tab.scan',
}

/** environmentId — настройка протокола ПК; kind — новый протокол (настройки задаются при добавлении). */
export type EnvironmentTarget = { environmentId: string } | { kind: EnvironmentKind }

interface EnvironmentDialogProps {
    target: EnvironmentTarget | null
    onClose: () => void
}

export function EnvironmentDialog({ target, onClose }: EnvironmentDialogProps) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const open = target !== null
    const onOpenChange = (v: boolean) => !v && onClose()
    const environmentId = target && 'environmentId' in target ? target.environmentId : null
    const newKind = target && 'kind' in target ? target.kind : null
    const env = useEnvironment(environmentId)
    const connected = useProjectStore((s) => (environmentId ? s.connections[environmentId]?.enabled ?? false : false))
    const environments = useProjectStore((s) => s.project?.environments)
    const others = useMemo(() => (environments ?? []).filter((e) => e.id !== environmentId), [environments, environmentId])
    const resources = useSystemResources(open)

    const [draft, setDraft] = useState<EnvironmentDraft | null>(null)
    const [tab, setTab] = useState<Tab>('link')
    const [submitted, setSubmitted] = useState(false)
    const [busy, setBusy] = useState(false)
    const initialInput = useRef('')
    const initialLink = useRef('')

    // Значения берутся из проекта в момент открытия и не сбрасываются, пока диалог открыт
    const wasOpen = useRef(false)
    useEffect(() => {
        if (open && !wasOpen.current && (env || newKind)) {
            const d = env ? draftFromEnvironment(env) : createDraft(newKind!)
            setDraft(d)
            initialInput.current = env ? JSON.stringify(buildEnvironmentInput(d)) : ''
            initialLink.current = JSON.stringify(d.link)
            setTab('link')
            setSubmitted(false)
        }
        wasOpen.current = open
    }, [open, env, newKind])

    // Новый протокол: первый свободный порт или интерфейс подставляется сам
    useEffect(() => {
        if (!newKind) return
        const busy = new Set(others.map((e) => getLinkResource(e.link)))
        const ports = resources.ports.filter((p) => !busy.has(`serial:${p.path}`))
        setDraft((d) => (d ? autoFillLink(d, ports, resources.interfaces) : d))
    }, [newKind, resources.ports, resources.interfaces, others])

    const errors = useMemo(() => {
        if (!draft) return {}
        const out = validateDraft(draft, t)
        // COM-порт и CAN-адаптер открываются одним протоколом — второму нужен свой переходник
        const resource = getLinkResource(draft.link)
        const owner = resource ? others.find((e) => getLinkResource(e.link) === resource) : undefined
        if (owner) {
            out['link.port'] = t('canvas.port.busy', {
                link: describeLink(owner.link),
                protocol: PROTOCOL_INFO[owner.kind].label,
            })
        }
        return out
    }, [draft, t, others])
    if (!draft || (!env && !newKind)) return null

    const shown = submitted ? errors : {}
    const unplaced = submitted ? getUnplacedErrors(errors, draft.kind) : []
    const changed = JSON.stringify(buildEnvironmentInput(draft)) !== initialInput.current
    const linkChanged = JSON.stringify(draft.link) !== initialLink.current
    const tabHasError = (tb: Tab) => submitted && Object.keys(errors).some((k) => k.startsWith(tb))

    async function handleSave() {
        if (!draft) return
        setSubmitted(true)
        const errorTab = getErrorTab(errors)
        if (errorTab) {
            setTab(errorTab)
            return
        }
        setBusy(true)
        try {
            if (environmentId) {
                const { project } = await runtimeApi.updateEnvironment(environmentId, buildEnvironmentInput(draft))
                useProjectStore.getState().applyProject(project)
                toast.success(t('setup.env.saved'), { description: t('setup.env.note') })
            } else {
                const { project } = await runtimeApi.addEnvironment(buildEnvironmentInput(draft))
                useProjectStore.getState().applyProject(project)
                toast.success(t('canvas.protocolAdded', { protocol: PROTOCOL_INFO[draft.kind].label }))
            }
            onOpenChange(false)
        } catch (e) {
            showError(e)
        } finally {
            setBusy(false)
        }
    }

    function resetTab() {
        if (!draft || tab === 'link') return
        setDraft({ ...draft, [tab]: getDefaults(draft.kind, tab) })
    }

    return (
        <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
            <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>{environmentId ? t('setup.env.title') : t('canvas.addProtocol')}</DialogTitle>
                    <DialogDescription>{PROTOCOL_INFO[draft.kind].label}</DialogDescription>
                </DialogHeader>

                <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
                    <TabsList>
                        {(['link', 'protocol', 'scan'] as const).map((tb) => (
                            <TabsTrigger key={tb} value={tb} className="gap-1.5">
                                {t(TAB_LABEL[tb])}
                                {tabHasError(tb) && <span className="h-1.5 w-1.5 rounded-full bg-destructive" />}
                            </TabsTrigger>
                        ))}
                    </TabsList>
                </Tabs>

                <form
                    id="environment-form"
                    className="-mx-6 flex-1 space-y-4 overflow-y-auto px-6 py-1"
                    onSubmit={(e) => {
                        e.preventDefault()
                        void handleSave()
                    }}
                >
                    {tab === 'link' && (
                        <>
                            <LinkFields
                                kind={draft.kind}
                                link={draft.link}
                                errors={shown}
                                resources={resources}
                                onChange={(link) => setDraft((d) => (d ? { ...d, link } : d))}
                            />
                            {environmentId && draft.kind === 'modbus-rtu' && draft.link.type === 'serial' && (
                                <DetectFormat
                                    environmentId={environmentId}
                                    port={draft.link.port}
                                    onFound={(format) => setDraft((d) => (d ? { ...d, link: { ...d.link, ...format } } : d))}
                                />
                            )}
                            {linkChanged && connected && (
                                <div className="flex gap-2 rounded-md border border-status-warning/40 bg-status-warning/10 p-3 text-xs">
                                    <AlertTriangle className="h-4 w-4 shrink-0 text-status-warning" />
                                    {t('setup.env.relink')}
                                </div>
                            )}
                        </>
                    )}

                    {tab !== 'link' && (
                        <>
                            <SettingsFields
                                specs={tab === 'protocol' ? PROTOCOL_SETTINGS[draft.kind] : SCAN_SETTINGS[draft.kind]}
                                values={tab === 'protocol' ? draft.protocol : draft.scan}
                                prefix={tab}
                                errors={shown}
                                onChange={(key, value) =>
                                    setDraft((d) => (d ? { ...d, [tab]: { ...d[tab], [key]: value } } : d))
                                }
                            />
                            <Button type="button" variant="ghost" size="sm" onClick={resetTab}>
                                <RotateCcw className="h-3.5 w-3.5" />
                                {t('setup.env.defaults')}
                            </Button>
                        </>
                    )}

                    {unplaced.length > 0 && (
                        <div className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs">
                            <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
                            <div>
                                <div className="font-medium">{t('setup.fixErrors')}</div>
                                {unplaced.map((m) => (
                                    <div key={m} className="font-mono">
                                        {m}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </form>

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                        {t('common.cancel')}
                    </Button>
                    <Button type="submit" form="environment-form" disabled={busy || !changed} className={cn(busy && 'gap-2')}>
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        {environmentId ? t('common.apply') : t('canvas.add')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}