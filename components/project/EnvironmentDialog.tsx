'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, AlertTriangle, Loader2, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { PROTOCOL_INFO } from '@core/models'
import { runtimeApi } from '@lib/api'
import { useEnvironment, useProjectStore } from '@lib/stores'
import { useErrorToast, useSystemResources } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation, type TranslationKey } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Tabs, TabsList, TabsTrigger } from '@components/ui/tabs'
import { LinkFields } from '@components/setup/LinkFields'
import { SettingsFields } from '@components/setup/SettingsFields'
import {
    PROTOCOL_SETTINGS,
    SCAN_SETTINGS,
    buildEnvironmentInput,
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

interface EnvironmentDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
}

export function EnvironmentDialog({ open, onOpenChange }: EnvironmentDialogProps) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const env = useEnvironment()
    const connected = useProjectStore((s) => s.connection?.enabled ?? false)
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
        if (open && !wasOpen.current && env) {
            const d = draftFromEnvironment(env)
            setDraft(d)
            initialInput.current = JSON.stringify(buildEnvironmentInput(d))
            initialLink.current = JSON.stringify(d.link)
            setTab('link')
            setSubmitted(false)
        }
        wasOpen.current = open
    }, [open, env])

    const errors = useMemo(() => (draft ? validateDraft(draft, t) : {}), [draft, t])
    if (!draft || !env) return null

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
            const { project } = await runtimeApi.updateEnvironment(buildEnvironmentInput(draft))
            useProjectStore.getState().applyProject(project)
            toast.success(t('setup.env.saved'), { description: t('setup.env.note') })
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
                    <DialogTitle>{t('setup.env.title')}</DialogTitle>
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
                        {t('common.apply')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}