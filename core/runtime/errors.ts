import { isAppError, type ErrorPayload } from '@core/models'
import { isDeviceExceptionError, isProtocolError } from '@core/protocols'
import { isCodecError } from '@core/values'

/** Любая ошибка → payload для клиента (код + параметры, текст собирает UI). */
export function toErrorPayload(e: unknown): ErrorPayload {
    if (isAppError(e)) return e.toPayload()

    if (isDeviceExceptionError(e)) {
        return {
            code: 'device-exception',
            message: e.message,
            params: {
                exceptionCode: e.exceptionCode,
                functionCode: e.functionCode,
                // Текст отказа (у BACnet — класс и код ошибки): интерфейс показывает его, если код не из Modbus
                ...(typeof e.params.description === 'string' ? { description: e.params.description } : {}),
            },
        }
    }

    if (isProtocolError(e)) {
        switch (e.kind) {
            case 'timeout':
                return { code: 'device-timeout', message: e.message, params: e.params }
            case 'frame':
                return { code: 'device-bad-response', message: e.message }
            case 'link':
                return { code: 'link-failed', message: e.message, params: e.params }
            case 'closed':
                return { code: 'not-connected', message: e.message }
            case 'aborted':
                return { code: 'request-aborted', message: e.message }
            case 'exception':
                // Отказ устройства в других протоколах: SDO abort, ошибка BACnet
                return { code: 'device-exception', message: e.message, params: e.params }
            case 'unsupported':
                return { code: 'protocol-unsupported', message: e.message }
        }
    }

    if (isCodecError(e)) {
        return { code: 'value-invalid', message: e.message, params: { reason: e.code, ...e.params } }
    }

    return { code: 'internal', message: e instanceof Error ? e.message : String(e) }
}