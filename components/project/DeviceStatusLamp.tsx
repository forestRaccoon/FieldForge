'use client'

import { Activity, AlertTriangle, CircleDashed, OctagonAlert, Unplug } from 'lucide-react'
import type { ProjectDevice } from '@core/models'
import type { DeviceLiveState } from '@core/runtime/types'
import { formatValue } from '@core/values'
import { getDeviceParameter, getDeviceProfile, useProjectStore } from '@lib/stores/project.store'
import { cn } from '@lib/utils'
import { describeError } from '@lib/i18n/errors'
import { formatAgo } from '@lib/i18n/time'
import type { Locale, Translate, TranslatePlural, TranslationKey } from '@/messages'

/**
 * Что показывает лампа:
 *   серая — нет связи / ждём ответа; красная — связь была и пропала;
 *   зелёная — на связи; зелёная с пульсом — работает (по status профиля); красный знак — авария (status.fault).
 */
export type IndicatorKind =
    | 'disconnected'
    | 'detached'
    | 'disabled'
    | 'noProfile'
    | 'profileIssue'
    | 'unknown'
    | 'offline'
    | 'online'
    | 'running'
    | 'fault'

export function getIndicator(
    device: ProjectDevice,
    live: DeviceLiveState | undefined,
    connectionEnabled: boolean,
    /** Устройство дотягивается проводами до порта ПК. */
    attached = true
): IndicatorKind {
    if (!device.enabled) return 'disabled'
    if (!attached) return 'detached'
    const profileState = live?.profileState ?? (device.profileRef ? 'ok' : 'none')
    if (profileState === 'none') return 'noProfile'
    if (profileState !== 'ok') return 'profileIssue'
    if (!connectionEnabled) return 'disconnected'
    if (!live || live.link === 'unknown') return 'unknown'
    if (live.link === 'offline') return 'offline'
    if (live.fault) return 'fault'
    return live.run === 'running' ? 'running' : 'online'
}

function labelKey(kind: IndicatorKind, live: DeviceLiveState | undefined): TranslationKey {
    switch (kind) {
        case 'running':
            return 'device.state.running'
        case 'fault':
            return 'device.state.fault'
        case 'online':
            // Профиль умеет определять «работает» — значит, сейчас остановлен
            return live?.hasStatus ? 'device.state.stopped' : 'device.state.online'
        case 'offline':
            return 'device.state.offline'
        case 'unknown':
            return 'device.state.unknown'
        case 'disconnected':
            return 'device.state.disconnected'
        case 'detached':
            return 'device.state.detached'
        case 'disabled':
            return 'device.state.disabled'
        case 'noProfile':
            return 'device.state.noProfile'
        case 'profileIssue':
            return live?.profileState === 'unsupported' ? 'device.state.profileUnsupported' : 'device.state.profileMissing'
    }
}

/** Текст подсказки: состояние, последняя ошибка, время последнего ответа. */
export function describeIndicator(
    kind: IndicatorKind,
    live: DeviceLiveState | undefined,
    t: Translate,
    tp: TranslatePlural,
    now: number,
    locale: string,
    /** Расшифровка кода аварии (useFaultText). */
    faultText?: string | null
): string {
    const lines = [t(labelKey(kind, live))]
    if (kind === 'fault' && faultText) lines.push(t('device.fault.code', { code: faultText }))
    if (live?.lastError && (kind === 'offline' || kind === 'unknown')) {
        lines.push(t('device.lastError', { error: describeError(live.lastError, t) }))
    }
    // Пока устройство на связи, опрос идёт непрерывно — время последнего ответа ничего не добавляет,
    // а «9 минут назад» вводит в заблуждение из-за редкой рассылки событий. Показываем его только без связи.
    if (kind === 'offline' || kind === 'unknown' || kind === 'disconnected') {
        const ago = formatAgo(live?.lastSeenAt, now, t, tp, locale)
        lines.push(ago ? t('device.lastSeen', { time: ago }) : t('device.neverSeen'))
    }
    return lines.join('\n')
}

export function DeviceStatusLamp({ kind, title, className }: { kind: IndicatorKind; title?: string; className?: string }) {
    const dot = 'h-2.5 w-2.5 rounded-full'
    let content: React.ReactNode
    switch (kind) {
        case 'running':
            content = <Activity className="h-3.5 w-3.5 animate-pulse text-status-online" />
            break
        case 'fault':
            content = <OctagonAlert className="h-3.5 w-3.5 text-status-error" />
            break
        case 'online':
            content = <span className={cn(dot, 'bg-status-online')} />
            break
        case 'offline':
            content = <span className={cn(dot, 'bg-status-error')} />
            break
        case 'unknown':
            content = <span className={cn(dot, 'animate-pulse bg-status-unknown')} />
            break
        case 'disconnected':
            content = <span className={cn(dot, 'bg-status-unknown/50')} />
            break
        case 'detached':
            content = <Unplug className="h-3.5 w-3.5 text-status-unknown" />
            break
        case 'disabled':
            content = <span className={cn(dot, 'border border-status-unknown')} />
            break
        case 'noProfile':
            content = <CircleDashed className="h-3.5 w-3.5 text-status-unknown" />
            break
        case 'profileIssue':
            content = <AlertTriangle className="h-3.5 w-3.5 text-status-warning" />
            break
    }
    return (
        <span
            role="img"
            aria-label={title}
            title={title}
            className={cn('inline-flex h-4 w-4 shrink-0 items-center justify-center', className)}
        >
            {content}
        </span>
    )
}
/** Расшифровка кода текущей аварии (status.fault.code) по последнему прочитанному значению; строкой — для селектора. */
export function useFaultText(deviceId: string, locale: Locale): string | null {
    return useProjectStore((s) => {
        if (!s.devices[deviceId]?.fault) return null
        const code = getDeviceProfile(s, deviceId)?.status?.fault?.code
        const value = code ? s.values[deviceId]?.[code]?.value : undefined
        const p = code && value !== undefined ? getDeviceParameter(s, deviceId, code) : null
        return p && value !== undefined ? formatValue(p, value, locale).text : null
    })
}
