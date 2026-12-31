'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { AlertTriangle, Cable, Loader2, Lock, PackageX } from 'lucide-react'
import { describeLink } from '@core/models'
import { runtimeApi } from '@lib/api'
import { toast } from 'sonner'
import { getLines, useProjectStore } from '@lib/stores'
import { useProjectCommands } from '@lib/hooks'
import { hasTranslation, useTranslation } from '@/messages'
import { Banner } from '@components/ui/banner'
import { Button } from '@components/ui/button'

/** Сколько устройств перечислять по именам в предупреждении о шине. */
const MAX_LISTED = 5

export function ProjectBanners() {
    const { t } = useTranslation()
    const streamState = useProjectStore((s) => s.streamState)
    const loadState = useProjectStore((s) => s.loadState)
    const missing = useProjectStore((s) => s.missingProfiles)
    const pending = useProjectStore((s) => s.pendingLinkPatch)
    const project = useProjectStore((s) => s.project)
    const patch = pending?.patch ?? null
    const connections = useProjectStore((s) => s.connections)
    const { applyLinkPatch, discardLinkPatch, takeOverPort } = useProjectCommands()

    // Уведомление, когда связь с сервером вернулась после обрыва
    const prevStream = useRef(streamState)
    useEffect(() => {
        if (prevStream.current === 'lost' && streamState === 'open') toast.success(t('stream.restored'))
        prevStream.current = streamState
    }, [streamState, t])

    const patchText = patch
        ? Object.entries(patch)
            .map(([field, value]) => {
                const key = `link.field.${field}`
                const valueKey = `setup.${field}.${value}`
                return `${hasTranslation(key) ? t(key) : field}: ${hasTranslation(valueKey) ? t(valueKey) : value}`
            })
            .join(', ')
        : ''

    // Устройства той же линии, в которые новые параметры шины ещё не записаны: после обновления подключения
    // они останутся на прежней скорости/формате и перестанут отвечать
    const stale =
        pending && project
            ? project.devices.filter(
                (d) => getLines(project).get(d.id) === pending.environmentId && !pending.deviceIds.includes(d.id)
            )
            : []
    const staleList =
        stale
            .slice(0, MAX_LISTED)
            .map((d) => d.name)
            .join(', ') + (stale.length > MAX_LISTED ? ` ${t('project.linkPatch.more', { count: stale.length - MAX_LISTED })}` : '')

    return (
        <>
            {loadState === 'closed' && <Banner tone="info" icon={Loader2} spin title={t('project.loading')} />}

            {streamState === 'lost' && loadState === 'ready' && (
                <Banner tone="warning" icon={Loader2} spin title={t('stream.lost')} />
            )}

            {patch && (
                <Banner
                    tone={stale.length > 0 ? 'warning' : 'info'}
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
                    {pending?.unconfirmed && <span className="mt-1 block">{t('project.linkPatch.unconfirmed')}</span>}
                    <span className="mt-1 block">
                        {stale.length > 0
                            ? t('project.linkPatch.stale', { list: staleList })
                            : t('project.linkPatch.allSwitched')}
                    </span>
                </Banner>
            )}

            {project?.environments.map((env) => {
                const c = connections[env.id]
                const holder = c?.enabled ? c.busy : c?.takenBy
                if (!holder) return null
                const link = describeLink(env.link)
                const waiting = c?.enabled === true
                return (
                    <Banner
                        key={env.id}
                        tone={waiting ? 'info' : 'warning'}
                        icon={Lock}
                        title={t(waiting ? 'connection.busy.title' : 'connection.takenBy.title', { link })}
                        actions={
                            <>
                                <Button size="sm" variant="ghost" onClick={() => void runtimeApi.disconnect(env.id).catch(() => undefined)}>
                                    {t(waiting ? 'connection.disconnectShort' : 'connection.hide')}
                                </Button>
                                <Button size="sm" onClick={() => void takeOverPort(env.id)}>
                                    {t('connection.takeover')}
                                </Button>
                            </>
                        }
                    >
                        {t(waiting ? 'connection.busy.text' : 'connection.takenBy.text', { name: holder.projectName })}
                    </Banner>
                )
            })}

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