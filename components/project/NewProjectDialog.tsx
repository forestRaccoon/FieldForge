'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, ChevronRight, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { PROTOCOL_INFO } from '@core/models'
import { api, toClientError } from '@lib/api'
import { useErrorToast, useSystemResources } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { FormField } from '@components/setup/FormField'
import { LinkFields } from '@components/setup/LinkFields'
import { ProtocolPicker } from '@components/setup/ProtocolPicker'
import { SettingsFields } from '@components/setup/SettingsFields'
import {
    PROTOCOL_SETTINGS,
    autoFillLink,
    buildEnvironmentInput,
    changeKind,
    createDraft,
    getUnplacedErrors,
    validateDraft,
    type EnvironmentDraft,
} from '@components/setup/environment-form'

interface NewProjectDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    onCreated: (projectId: string) => void
}

export function NewProjectDialog({ open, onOpenChange, onCreated }: NewProjectDialogProps) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const resources = useSystemResources(open)

    const [name, setName] = useState('')
    const [nameError, setNameError] = useState<string | null>(null)
    const [draft, setDraft] = useState<EnvironmentDraft>(() => createDraft('modbus-rtu'))
    const [advanced, setAdvanced] = useState(false)
    const [submitted, setSubmitted] = useState(false)
    const [busy, setBusy] = useState(false)

    // Форма очищается при каждом открытии
    const wasOpen = useRef(false)
    useEffect(() => {
        if (open && !wasOpen.current) {
            setName('')
            setNameError(null)
            setDraft(createDraft('modbus-rtu'))
            setAdvanced(false)
            setSubmitted(false)
        }
        wasOpen.current = open
    }, [open])

    // Первый порт или интерфейс подставляется сам
    useEffect(() => {
        setDraft((d) => autoFillLink(d, resources.ports, resources.interfaces))
    }, [resources.ports, resources.interfaces, draft.kind])

    const errors = useMemo(() => validateDraft(draft, t), [draft, t])
    const shown = submitted ? errors : {}
    const unplaced = submitted ? getUnplacedErrors(errors, draft.kind) : []
    const availability = resources.protocols.find((p) => p.kind === draft.kind)
    const unavailable = availability ? !availability.available : false

    async function handleCreate() {
        setSubmitted(true)
        const trimmed = name.trim()
        if (!trimmed) {
            setNameError(t('setup.error.required'))
            return
        }
        if (Object.keys(errors).length > 0 || unavailable) {
            if (!advanced && Object.keys(errors).some((k) => k.startsWith('protocol'))) setAdvanced(true)
            return
        }

        setBusy(true)
        try {
            const result = await api.post<{ projectId: string; fileName: string }>('/api/projects', {
                name: trimmed,
                environment: buildEnvironmentInput(draft),
            })
            toast.success(t('setup.created', { name: trimmed }))
            onCreated(result.projectId)
        } catch (e) {
            if (toClientError(e).code === 'project-exists') setNameError(t('error.code.project-exists'))
            else showError(e)
        } finally {
            setBusy(false)
        }
    }

    return (
        <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
            <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>{t('setup.newProject')}</DialogTitle>
                    <DialogDescription>{t('setup.newProject.text')}</DialogDescription>
                </DialogHeader>

                <form
                    id="new-project-form"
                    className="-mx-6 flex-1 space-y-5 overflow-y-auto px-6 py-1"
                    onSubmit={(e) => {
                        e.preventDefault()
                        void handleCreate()
                    }}
                >
                    <FormField label={t('setup.name')} htmlFor="project-name" error={nameError ?? undefined}>
                        <Input
                            id="project-name"
                            autoFocus
                            value={name}
                            maxLength={200}
                            placeholder={t('setup.namePlaceholder')}
                            onChange={(e) => {
                                setName(e.target.value)
                                setNameError(null)
                            }}
                            className={cn(nameError && 'border-destructive')}
                        />
                    </FormField>

                    <FormField
                        label={t('setup.protocol')}
                        error={unavailable ? t('setup.protocol.unavailable', { protocol: PROTOCOL_INFO[draft.kind].label }) : undefined}
                    >
                        <ProtocolPicker
                            value={draft.kind}
                            protocols={resources.protocols}
                            onChange={(kind) => setDraft((d) => changeKind(d, kind))}
                        />
                    </FormField>

                    <div className="space-y-4 rounded-md border p-4">
                        <div className="text-sm font-medium">{t('setup.connection')}</div>
                        <LinkFields
                            kind={draft.kind}
                            link={draft.link}
                            errors={shown}
                            resources={resources}
                            onChange={(link) => setDraft((d) => ({ ...d, link }))}
                        />
                    </div>

                    <div>
                        <button
                            type="button"
                            onClick={() => setAdvanced((a) => !a)}
                            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                        >
                            <ChevronRight className={cn('h-4 w-4 transition-transform', advanced && 'rotate-90')} />
                            {t('setup.advanced')}
                        </button>
                        {advanced && (
                            <div className="mt-3">
                                <SettingsFields
                                    specs={PROTOCOL_SETTINGS[draft.kind]}
                                    values={draft.protocol}
                                    prefix="protocol"
                                    errors={shown}
                                    onChange={(key, value) =>
                                        setDraft((d) => ({ ...d, protocol: { ...d.protocol, [key]: value } }))
                                    }
                                />
                            </div>
                        )}
                    </div>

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
                    <Button type="submit" form="new-project-form" disabled={busy || unavailable}>
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        {busy ? t('setup.creating') : t('setup.create')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}