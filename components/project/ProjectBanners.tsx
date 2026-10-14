'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { AlertTriangle, Cable, Copy, Loader2, PackageX } from 'lucide-react'
import { toast } from 'sonner'
import { confirmAction, useProjectStore } from '@lib/stores'
import { useProjectCommands } from '@lib/hooks'
import { hasTranslation, useTranslation } from '@/messages'
import { Banner } from '@components/ui/banner'
import { Button } from '@components/ui/button'

interface ProjectBannersProps {
    onReopen: () => void
}

export function ProjectBanners({ onReopen }: ProjectBannersProps) {
    const { t } = useTranslation()
    const streamState = useProjectStore((s) => s.streamState)
    const loadState = useProjectStore((s) => s.loadState)
    const missing = useProjectStore((s) => s.missingProfiles)
    const patch = useProjectStore((s) => s.pendingLinkPatch?.patch ?? null)
    const { applyLinkPatch, discardLinkPatch } = useProjectCommands()

    // Уведомление, когда связь с сервером вернулась после обрыва
    const prevStream = useRef(streamState)
    useEffect(() => {
        if (prevStream.current === 'lost' && streamState === 'open') toast.success(t('stream.restored'))
        prevStream.current = streamState
    }, [streamState, t])

    async function handleReopen() {
        if (await confirmAction({ title: t('project.reopen'), description: t('project.reopenConfirm') })) onReopen()
    }

    const patchText = patch
        ? Object.entries(patch)
            .map(([field, value]) => {
                const key = `link.field.${field}`
                return `${hasTranslation(key) ? t(key) : field}: ${value}`
            })
            .join(', ')
        : ''

    return (
        <>
            {loadState === 'replaced' && (
                <Banner
                    tone="error"
                    icon={Copy}
                    title={t('project.replaced')}
                    actions={
                        <Button size="sm" variant="outline" onClick={() => void handleReopen()}>
                            {t('project.reopen')}
                        </Button>
                    }
                />
            )}

            {loadState === 'closed' && <Banner tone="info" icon={Loader2} spin title={t('project.loading')} />}

            {streamState === 'lost' && loadState === 'ready' && (
                <Banner tone="warning" icon={Loader2} spin title={t('stream.lost')} />
            )}

            {patch && (
                <Banner
                    tone="info"
                    icon={Cable}
                    title={t('project.linkPatch.title')}
                    actions={
                        <>
                            <Button size="sm" variant="ghost" onClick={() => void discardLinkPatch()}>
                                {t('project.linkPatch.discard')}
                            </Button>
                            <Button size="sm" onClick={() => void applyLinkPatch()}>
                                {t('project.linkPatch.apply')}
                            </Button>
                        </>
                    }
                >
                    {t('project.linkPatch.text', { changes: patchText })}
                </Banner>
            )}

            {missing.length > 0 && (
                <Banner
                    tone="warning"
                    icon={missing.length > 0 ? PackageX : AlertTriangle}
                    actions={
                        <Button size="sm" variant="outline" asChild>
                            <Link href="/catalog">{t('project.missingProfiles.action')}</Link>
                        </Button>
                    }
                >
                    {t('project.missingProfiles', { list: missing.join(', ') })}
                </Banner>
            )}
        </>
    )
}