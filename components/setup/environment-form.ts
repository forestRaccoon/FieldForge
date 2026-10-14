import { z } from 'zod'
import {
    BACNET_MSTP_BAUD_RATES,
    BacnetIpEnvironmentSchema,
    BacnetMstpEnvironmentSchema,
    CanopenEnvironmentSchema,
    EnvironmentSchema,
    EthernetIpEnvironmentSchema,
    ModbusRtuEnvironmentSchema,
    ModbusTcpEnvironmentSchema,
    getProtocolLinkType,
    parseCidr,
    portFingerprintOf,
    type CanLinkConfig,
    type ComPortInfo,
    type EnvironmentKind,
    type IpLinkConfig,
    type NetworkInterfaceInfo,
    type ProjectEnvironment,
    type SerialLinkConfig,
} from '@core/models'
import { sortInterfaces } from '@lib/utils/interfaces'
import type { Translate, TranslationKey } from '@/messages'

// =============================================================================
// ЧЕРНОВИК ОКРУЖЕНИЯ (состояние формы)
// =============================================================================

export type LinkDraft = SerialLinkConfig | IpLinkConfig | CanLinkConfig
export type SettingsDraft = Record<string, unknown>

export interface EnvironmentDraft {
    kind: EnvironmentKind
    link: LinkDraft
    protocol: SettingsDraft
    scan: SettingsDraft
}

/** Ключ ошибки — путь поля: "link.port", "protocol.timeout", "scan.range". */
export type FormErrors = Record<string, string>

const SCHEMAS = {
    'modbus-rtu': ModbusRtuEnvironmentSchema,
    'modbus-tcp': ModbusTcpEnvironmentSchema,
    canopen: CanopenEnvironmentSchema,
    'bacnet-ip': BacnetIpEnvironmentSchema,
    'bacnet-mstp': BacnetMstpEnvironmentSchema,
    'ethernet-ip': EthernetIpEnvironmentSchema,
} satisfies Record<EnvironmentKind, z.AnyZodObject>

/** Значения по умолчанию берутся из схемы — один источник правды. */
export function getDefaults(kind: EnvironmentKind, part: 'protocol' | 'scan'): SettingsDraft {
    const shape = SCHEMAS[kind].shape as Record<string, z.ZodTypeAny>
    return { ...(shape[part].parse(undefined) as SettingsDraft) }
}

export function defaultLink(kind: EnvironmentKind): LinkDraft {
    switch (getProtocolLinkType(kind)) {
        case 'serial':
            return {
                type: 'serial',
                port: '',
                baudRate: kind === 'bacnet-mstp' ? 38400 : 19200,
                dataBits: 8,
                parity: 'none',
                stopBits: 1,
            }
        case 'ip':
            return { type: 'ip', interfaceName: '', network: '' }
        case 'can':
            return { type: 'can', adapter: 'slcan', port: '', serialBaudRate: 115200, bitrate: 250000 }
    }
}

export function createDraft(kind: EnvironmentKind): EnvironmentDraft {
    return { kind, link: defaultLink(kind), protocol: getDefaults(kind, 'protocol'), scan: getDefaults(kind, 'scan') }
}

/** Смена протокола: канал того же типа сохраняется (тот же COM-порт, тот же интерфейс). */
export function changeKind(draft: EnvironmentDraft, kind: EnvironmentKind): EnvironmentDraft {
    const next = createDraft(kind)
    if (draft.link.type === next.link.type) {
        next.link = draft.link
        if (
            next.link.type === 'serial' &&
            kind === 'bacnet-mstp' &&
            !(BACNET_MSTP_BAUD_RATES as readonly number[]).includes(next.link.baudRate)
        ) {
            next.link = { ...next.link, baudRate: 38400 }
        }
    }
    return next
}

export function draftFromEnvironment(env: ProjectEnvironment): EnvironmentDraft {
    return {
        kind: env.kind,
        link: JSON.parse(JSON.stringify(env.link)) as LinkDraft,
        protocol: JSON.parse(JSON.stringify(env.protocol)) as SettingsDraft,
        scan: JSON.parse(JSON.stringify(env.scan)) as SettingsDraft,
    }
}

/** Окружение без id — для POST /api/projects и PATCH /api/runtime/environment. */
export function buildEnvironmentInput(d: EnvironmentDraft): Record<string, unknown> {
    return { kind: d.kind, link: d.link, protocol: d.protocol, scan: d.scan }
}

/** Первый подходящий порт или интерфейс, если поле пустое. */
export function autoFillLink(d: EnvironmentDraft, ports: ComPortInfo[], interfaces: NetworkInterfaceInfo[]): EnvironmentDraft {
    const link = d.link
    if ((link.type === 'serial' || (link.type === 'can' && link.adapter === 'slcan')) && !link.port && ports.length > 0) {
        const preferred =
            link.type === 'can'
                ? ports.find((p) => p.canAdapter) ?? ports[0]
                : ports.find((p) => !p.canAdapter) ?? ports[0]
        return { ...d, link: { ...link, port: preferred.path, portFingerprint: portFingerprintOf(preferred) } }
    }
    if (link.type === 'ip' && !link.interfaceName && interfaces.length > 0) {
        const best = sortInterfaces(interfaces).find((i) => !i.isApipa)
        if (best) {
            return {
                ...d,
                link: {
                    ...link,
                    interfaceName: best.name,
                    network: best.cidr,
                    interfaceFingerprint: best.mac ? { macAddress: best.mac } : undefined,
                },
            }
        }
    }
    return d
}

// =============================================================================
// ОПИСАНИЕ ПОЛЕЙ НАСТРОЕК
// =============================================================================

export interface SettingSpec {
    key: string
    label: TranslationKey
    kind: 'int' | 'number' | 'bool' | 'range'
    min?: number
    max?: number
    step?: number
    unit?: TranslationKey
    hint?: TranslationKey
}

const ms: TranslationKey = 'setup.unit.ms'

const COMMON: SettingSpec[] = [
    { key: 'timeout', label: 'setup.field.timeout', kind: 'int', min: 50, max: 60_000, unit: ms },
    { key: 'retries', label: 'setup.field.retries', kind: 'int', min: 0, max: 10 },
    { key: 'statusIntervalMs', label: 'setup.field.statusIntervalMs', kind: 'int', min: 200, max: 60_000, unit: ms },
    {
        key: 'watchIntervalMs',
        label: 'setup.field.watchIntervalMs',
        kind: 'int',
        min: 200,
        max: 60_000,
        unit: ms,
        hint: 'setup.hint.watchIntervalMs',
    },
]

const MAX_READ: SettingSpec = {
    key: 'maxReadRegisters',
    label: 'setup.field.maxReadRegisters',
    kind: 'int',
    min: 1,
    max: 125,
    hint: 'setup.hint.maxReadRegisters',
}
const DEVICE_PORT: SettingSpec = { key: 'port', label: 'setup.field.port', kind: 'int', min: 1, max: 65535 }
const WRITE_PRIORITY: SettingSpec = {
    key: 'writePriority',
    label: 'setup.field.writePriority',
    kind: 'int',
    min: 1,
    max: 16,
    hint: 'setup.hint.writePriority',
}

export const PROTOCOL_SETTINGS: Record<EnvironmentKind, SettingSpec[]> = {
    'modbus-rtu': [
        ...COMMON,
        MAX_READ,
        {
            key: 'interFrameDelay',
            label: 'setup.field.interFrameDelay',
            kind: 'int',
            min: 0,
            max: 1000,
            unit: ms,
            hint: 'setup.hint.interFrameDelay',
        },
    ],
    'modbus-tcp': [
        ...COMMON,
        MAX_READ,
        { key: 'connectTimeout', label: 'setup.field.connectTimeout', kind: 'int', min: 100, max: 60_000, unit: ms },
        DEVICE_PORT,
    ],
    canopen: [
        ...COMMON,
        {
            key: 'heartbeatTimeoutFactor',
            label: 'setup.field.heartbeatTimeoutFactor',
            kind: 'number',
            min: 1.1,
            max: 10,
            step: 0.1,
            hint: 'setup.hint.heartbeatTimeoutFactor',
        },
        { key: 'startNodes', label: 'setup.field.startNodes', kind: 'bool' },
    ],
    'bacnet-ip': [
        ...COMMON,
        { key: 'localPort', label: 'setup.field.localPort', kind: 'int', min: 1, max: 65535 },
        DEVICE_PORT,
        WRITE_PRIORITY,
    ],
    'bacnet-mstp': [
        ...COMMON,
        { key: 'stationMac', label: 'setup.field.stationMac', kind: 'int', min: 0, max: 127 },
        { key: 'maxMaster', label: 'setup.field.maxMaster', kind: 'int', min: 1, max: 127 },
        { key: 'maxInfoFrames', label: 'setup.field.maxInfoFrames', kind: 'int', min: 1, max: 255 },
        WRITE_PRIORITY,
    ],
    'ethernet-ip': [
        ...COMMON,
        { key: 'connectTimeout', label: 'setup.field.connectTimeout', kind: 'int', min: 100, max: 60_000, unit: ms },
        DEVICE_PORT,
    ],
}

export const SCAN_SETTINGS: Record<EnvironmentKind, SettingSpec[]> = {
    'modbus-rtu': [
        { key: 'timeout', label: 'setup.field.scanTimeout', kind: 'int', min: 20, max: 10_000, unit: ms, hint: 'setup.hint.scanTimeout' },
        { key: 'retries', label: 'setup.field.scanRetries', kind: 'int', min: 0, max: 3 },
        { key: 'range', label: 'setup.field.range', kind: 'range', min: 1, max: 247 },
    ],
    'modbus-tcp': [
        { key: 'timeout', label: 'setup.field.scanTimeout', kind: 'int', min: 50, max: 10_000, unit: ms, hint: 'setup.hint.scanTimeout' },
        { key: 'concurrency', label: 'setup.field.concurrency', kind: 'int', min: 1, max: 100 },
        { key: 'unitId', label: 'setup.field.unitId', kind: 'int', min: 0, max: 255 },
    ],
    canopen: [
        { key: 'timeout', label: 'setup.field.scanTimeout', kind: 'int', min: 20, max: 10_000, unit: ms, hint: 'setup.hint.scanTimeout' },
        { key: 'range', label: 'setup.field.range', kind: 'range', min: 1, max: 127 },
    ],
    'bacnet-ip': [{ key: 'timeout', label: 'setup.field.whoIsTimeout', kind: 'int', min: 100, max: 30_000, unit: ms }],
    'bacnet-mstp': [{ key: 'timeout', label: 'setup.field.whoIsTimeout', kind: 'int', min: 100, max: 30_000, unit: ms }],
    'ethernet-ip': [{ key: 'timeout', label: 'setup.field.scanTimeout', kind: 'int', min: 100, max: 30_000, unit: ms }],
}

// =============================================================================
// ПРОВЕРКА
// =============================================================================

const TEMP_ID = '00000000-0000-4000-8000-000000000000'
const LINK_FIELD_KEYS = ['link.port', 'link.interfaceName', 'link.network']

function checkNumber(spec: SettingSpec, v: unknown, t: Translate): string | null {
    if (typeof v !== 'number' || Number.isNaN(v)) return t('setup.error.number')
    if (spec.kind !== 'number' && !Number.isInteger(v)) return t('setup.error.integer')
    if (spec.min !== undefined && v < spec.min) return t('setup.error.min', { min: spec.min })
    if (spec.max !== undefined && v > spec.max) return t('setup.error.max', { max: spec.max })
    return null
}

function checkSpecs(specs: SettingSpec[], values: SettingsDraft, prefix: string, t: Translate, out: FormErrors): void {
    for (const spec of specs) {
        const v = values[spec.key]
        const path = `${prefix}.${spec.key}`
        if (spec.kind === 'bool') continue
        if (spec.kind === 'range') {
            const pair = Array.isArray(v) ? v : []
            const error = checkNumber(spec, pair[0], t) ?? checkNumber(spec, pair[1], t)
            if (error) out[path] = error
            else if ((pair[0] as number) > (pair[1] as number)) out[path] = t('setup.error.range')
            continue
        }
        const error = checkNumber(spec, v, t)
        if (error) out[path] = error
    }
}

/** Ошибки формы на языке интерфейса. Пустой объект — можно сохранять. */
export function validateDraft(d: EnvironmentDraft, t: Translate): FormErrors {
    const errors: FormErrors = {}
    const link = d.link

    if ((link.type === 'serial' || (link.type === 'can' && link.adapter === 'slcan')) && !link.port.trim()) {
        errors['link.port'] = t('setup.error.portRequired')
    }
    if (link.type === 'ip') {
        if (!link.interfaceName.trim()) errors['link.interfaceName'] = t('setup.error.interfaceRequired')
        if (!parseCidr(link.network)) errors['link.network'] = t('setup.error.networkInvalid')
    }

    checkSpecs(PROTOCOL_SETTINGS[d.kind], d.protocol, 'protocol', t, errors)
    checkSpecs(SCAN_SETTINGS[d.kind], d.scan, 'scan', t, errors)

    // Итоговая проверка той же схемой, что на сервере
    if (Object.keys(errors).length === 0) {
        const result = EnvironmentSchema.safeParse({ ...buildEnvironmentInput(d), id: TEMP_ID })
        if (!result.success) {
            for (const issue of result.error.issues) {
                const path = issue.path.join('.') || '_'
                errors[path] ??= issue.message
            }
        }
    }
    return errors
}

/** Ошибки, которые не показаны у конкретного поля (для общего списка внизу формы). */
export function getUnplacedErrors(errors: FormErrors, kind: EnvironmentKind): string[] {
    const placed = new Set<string>([
        ...LINK_FIELD_KEYS,
        ...PROTOCOL_SETTINGS[kind].map((s) => `protocol.${s.key}`),
        ...SCAN_SETTINGS[kind].map((s) => `scan.${s.key}`),
    ])
    return Object.entries(errors)
        .filter(([key]) => !placed.has(key))
        .map(([key, message]) => (key === '_' ? message : `${key}: ${message}`))
}

/** Вкладка, на которой первая ошибка. */
export function getErrorTab(errors: FormErrors): 'link' | 'protocol' | 'scan' | null {
    const first = Object.keys(errors)[0]
    if (!first) return null
    if (first.startsWith('protocol')) return 'protocol'
    if (first.startsWith('scan')) return 'scan'
    return 'link'
}