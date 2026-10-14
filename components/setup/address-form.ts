import { ipv4ToNumber, type AddressFieldSpec, type DeviceAddress } from '@core/models'
import type { Translate, TranslationKey } from '@/messages'

export const ADDRESS_FIELD_LABEL: Record<string, TranslationKey> = {
    slaveId: 'address.field.slaveId',
    unitId: 'address.field.unitId',
    host: 'address.field.host',
    port: 'address.field.port',
    nodeId: 'address.field.nodeId',
    deviceInstance: 'address.field.deviceInstance',
    mac: 'address.field.mac',
}

export function addressFieldLabel(name: string, t: Translate): string {
    const key = ADDRESS_FIELD_LABEL[name]
    return key ? t(key) : name
}

/** Адрес → строки полей формы. */
export function addressToValues(fields: AddressFieldSpec[], address: DeviceAddress | null): Record<string, string> {
    const a = (address ?? {}) as unknown as Record<string, unknown>
    const out: Record<string, string> = {}
    for (const f of fields) {
        const v = a[f.name]
        out[f.name] = v === undefined || v === null ? '' : String(v)
    }
    return out
}

/** Строки полей → адрес и ошибки на языке интерфейса. */
export function valuesToAddress(
    fields: AddressFieldSpec[],
    values: Record<string, string>,
    t: Translate
): { address: Record<string, unknown>; errors: Record<string, string> } {
    const address: Record<string, unknown> = {}
    const errors: Record<string, string> = {}
    for (const f of fields) {
        const raw = (values[f.name] ?? '').trim()
        if (!raw) {
            if (!f.optional) errors[f.name] = t('setup.error.required')
            continue
        }
        if (f.type === 'ipv4') {
            if (ipv4ToNumber(raw) === null) errors[f.name] = t('setup.error.ipv4')
            else address[f.name] = raw
            continue
        }
        const n = Number(raw)
        if (!Number.isInteger(n)) errors[f.name] = t('setup.error.integer')
        else if (f.min !== undefined && n < f.min) errors[f.name] = t('setup.error.min', { min: f.min })
        else if (f.max !== undefined && n > f.max) errors[f.name] = t('setup.error.max', { max: f.max })
        else address[f.name] = n
    }
    return { address, errors }
}