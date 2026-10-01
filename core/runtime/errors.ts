import { isAppError, type ErrorPayload } from '@core/models'
import { DeviceExceptionError, ProtocolError } from '@core/protocols'
import { CodecError } from '@core/values'

/** Любая ошибка → payload для клиента (код + параметры, текст собирает UI). */
export function toErrorPayload(e: unknown): ErrorPayload {
    if (isAppError(e)) return e.toPayload()

    if (e instanceof DeviceExceptionError) {
        return {
            code: 'device-exception',
            message: e.message,
            params: { exceptionCode: e.exceptionCode, functionCode: e.functionCode },
        }
    }

    if (e instanceof ProtocolError) {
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

    if (e instanceof CodecError) {
        return { code: 'value-invalid', message: e.message, params: { reason: e.code, ...e.params } }
    }

    return { code: 'internal', message: e instanceof Error ? e.message : String(e) }
}