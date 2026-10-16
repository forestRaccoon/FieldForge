import { isAbortError, toClientError, type ClientErrorCode } from '@lib/api/client'
import { hasTranslation, type Translate, type TranslationParams } from '@/messages'

/** Коды, у которых текст сервера полезен как пояснение (имя порта, причина ОС и т. п.). */
const DETAIL_CODES = new Set<ClientErrorCode>([
    'link-failed',
    'internal',
    'protocol-unsupported',
    'unsupported-format',
    'conflict',
    'bad-request',
    'profile-conflict',
])

function toParams(params: Record<string, unknown>): TranslationParams {
    const out: TranslationParams = {}
    for (const [k, v] of Object.entries(params)) {
        if (typeof v === 'string' || typeof v === 'number') out[k] = v
    }
    return out
}

/** Проверка значения (validateValue / parseInput) → текст. */
export function describeValueIssue(
    issue: { code: string; params?: Record<string, string | number> },
    t: Translate
): string {
    const key = `value.issue.${issue.code}`
    return hasTranslation(key) ? t(key, issue.params) : issue.code
}

/** Любая ошибка (ApiClientError, ErrorPayload, Error) → короткий понятный текст на языке интерфейса. */
export function describeError(e: unknown, t: Translate): string {
    const info = toClientError(e)
    const params = toParams(info.params)
    const reason = typeof params.reason === 'string' ? params.reason : null

    switch (info.code) {
        case 'value-invalid':
            if (reason) {
                const key = `value.issue.${reason}`
                if (hasTranslation(key)) return t(key, params)
            }
            break
        case 'write-requires-stop':
            if (params.state === 'unknown') return t('error.code.write-requires-stop.unknown')
            break
        case 'write-forbidden':
        case 'conflict':
            if (reason) {
                const key = `error.code.${info.code}.${reason}`
                if (hasTranslation(key)) return t(key)
            }
            break
        case 'device-exception': {
            const code = params.exceptionCode
            // Коды Modbus — однобайтовые; у CANopen (SDO abort) и BACnet — другие диапазоны
            if (typeof code === 'number' && code <= 0xff) {
                const key = `modbus.exception.${code}`
                if (hasTranslation(key)) return t('error.code.device-exception.named', { name: t(key) })
            }
            // BACnet: класс и код ошибки устройства (unknown-object, write-access-denied…)
            if (typeof code === 'number' && code > 0xff && typeof params.description === 'string') {
                return t('error.code.device-exception.named', { name: params.description })
            }
            break
        }
    }

    const key = `error.code.${info.code}`
    if (hasTranslation(key)) return t(key)
    return info.message || t('error.unknown')
}

/** Вторая строка уведомления: детали от сервера или первая ошибка схемы. */
export function describeErrorDetail(e: unknown): string | null {
    const info = toClientError(e)
    if (info.code === 'schema' && Array.isArray(info.details)) {
        const first = info.details[0] as { path?: string; message?: string } | undefined
        if (first?.message) return first.path ? `${first.path}: ${first.message}` : first.message
    }
    return DETAIL_CODES.has(info.code) && info.message ? info.message : null
}

/** Отмена запроса — не ошибка, её не показываем. */
export function isSilentError(e: unknown): boolean {
    return isAbortError(e) || toClientError(e).code === 'request-aborted'
}