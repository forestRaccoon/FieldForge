'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { api, toClientError } from '@lib/api'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { FormField } from '@components/setup/FormField'

interface NewProjectDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    onCreated: (projectId: string) => void
}

/** Новый проект — только имя: протоколы добавляются потом на ПК на схеме. */
export function NewProjectDialog({ open, onOpenChange, onCreated }: NewProjectDialogProps) {
    const { t } = useTranslation()
    const showError = useErrorToast()

    const [name, setName] = useState('')
    const [nameError, setNameError] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)

    // Форма очищается при каждом открытии
    const wasOpen = useRef(false)
    useEffect(() => {
        if (open && !wasOpen.current) {
            setName('')
            setNameError(null)
        }
        wasOpen.current = open
    }, [open])

    async function handleCreate() {
        const trimmed = name.trim()
        if (!trimmed) {
            setNameError(t('setup.error.required'))
            return
        }
        setBusy(true)
        try {
            const result = await api.post<{ projectId: string; fileName: string }>('/api/projects', { name: trimmed })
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
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{t('setup.newProject')}</DialogTitle>
                    <DialogDescription>{t('setup.newProject.text')}</DialogDescription>
                </DialogHeader>

                <form
                    id="new-project-form"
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
                </form>

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                        {t('common.cancel')}
                    </Button>
                    <Button type="submit" form="new-project-form" disabled={busy}>
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        {busy ? t('setup.creating') : t('setup.create')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
