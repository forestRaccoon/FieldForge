'use client'

import Link from 'next/link'
import { AlertTriangle, CircleDashed, Loader2, PackageX, PauseCircle, ScanSearch } from 'lucide-react'
import { runtimeApi } from '@lib/api'
import { useProjectStore } from '@lib/stores'
import { useDeviceActions, useErrorToast } from '@lib/hooks'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'

export type BlockReason = 'none' | 'missing' | 'unsupported' | 'disabled'

interface DeviceBlockedProps {
    deviceId: string
    reason: BlockReason
    profileRef: string | null
    protocol: string
    connected: boolean
}

/** Вместо таблицы: почему параметры недоступны и что с этим сделать. */
export function DeviceBlocked({ deviceId, reason, profileRef, protocol, connected }: DeviceBlockedProps) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const { identify, identifying } = useDeviceActions(deviceId)

    async function enable() {
        try {
            const { project } = await runtimeApi.patchDevice(deviceId, { enabled: true })
            useProjectStore.getState().applyProject(project)
        } catch (e) {
            showError(e)
        }
    }

    const key = profileRef ?? ''
    let icon: React.ReactNode
    let title: string
    let text: string
    let action: React.ReactNode = null

    switch (reason) {
        case 'none':
            icon = <CircleDashed className="h-10 w-10 text-muted-foreground/60" />
            title = t('device.noProfile.title')
            text = t('device.noProfile.hint')
            action = (
                <Button
                    onClick={() => void identify()}
                    disabled={!connected || identifying}
                    title={connected ? undefined : t('device.identifyNeedsConnection')}
                >
                    {identifying ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanSearch className="h-4 w-4" />}
                    {identifying ? t('device.identifying') : t('device.identify')}
                </Button>
            )
            break
        case 'missing':
            icon = <PackageX className="h-10 w-10 text-status-warning" />
            title = t('device.state.profileMissing')
            text = t('device.profileMissing.hint', { key })
            action = (
                <Button variant="outline" asChild>
                    <Link href="/catalog">{t('device.openCatalog')}</Link>
                </Button>
            )
            break
        case 'unsupported':
            icon = <AlertTriangle className="h-10 w-10 text-status-warning" />
            title = t('device.state.profileUnsupported')
            text = t('device.profileUnsupported.hint', { key, protocol })
            break
        case 'disabled':
            icon = <PauseCircle className="h-10 w-10 text-muted-foreground/60" />
            title = t('device.state.disabled')
            text = t('device.enabledHint')
            action = <Button onClick={() => void enable()}>{t('device.enable')}</Button>
            break
    }

    return (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
            {icon}
            <div className="font-medium">{title}</div>
            <div className="max-w-md text-sm text-muted-foreground">{text}</div>
            {action && <div className="mt-2">{action}</div>}
        </div>
    )
}