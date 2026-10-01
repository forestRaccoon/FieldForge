import type { Translate, TranslatePlural } from '@/messages'

/** «только что», «5 секунд назад», «3 минуты назад». Старше суток — дата и время. */
export function formatAgo(iso: string | null | undefined, now: number, t: Translate, tp: TranslatePlural, locale: string): string | null {
    if (!iso) return null
    const at = Date.parse(iso)
    if (Number.isNaN(at)) return null
    const seconds = Math.max(0, Math.round((now - at) / 1000))
    if (seconds < 5) return t('time.justNow')
    if (seconds < 60) return tp('time.secondsAgo', seconds)
    const minutes = Math.floor(seconds / 60)
    if (minutes < 60) return tp('time.minutesAgo', minutes)
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return tp('time.hoursAgo', hours)
    return new Date(at).toLocaleString(locale)
}