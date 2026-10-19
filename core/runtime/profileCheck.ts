import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
    AppError,
    EnvironmentSchema,
    SECTION_NAMES,
    formatZodIssues,
    getLinkResource,
    parseDeviceAddress,
    profileSupportsEnvironment,
    PROTOCOL_INFO,
    type AttachedDevice,
    type ErrorPayload,
    type ParameterValue,
    type Profile,
    type ProjectEnvironment,
    type SectionName,
} from '@core/models'
import { createProtocolDriver } from '@core/protocols/catalog'
import { isProtocolError } from '@core/protocols/errors'
import { validateValue, type ValueIssue } from '@core/values'
import { createLogger } from '@core/utils/logger'
import { DeviceRuntime } from './DeviceRuntime'
import { toErrorPayload } from './errors'

const log = createLogger('ProfileCheck')

// =============================================================================
// ПРОВЕРКА ПРОФИЛЯ НА ПРИВОДЕ (каталог, без проекта)
// =============================================================================
//
// Свой драйвер на время проверки: читаются все читаемые параметры профиля, каждое значение проверяется
// по описанию в профиле (диапазон, список, разряды). Так находятся ошибки профиля, собранного по
// руководству: неверный шаг, частота вместо процентов, полубайты вместо десятичных разрядов, нет регистра.

/** Параметров за один шаг: прогресс виден, а шина не простаивает между блоками. */
const CHUNK = 40

export const ProfileCheckRequestSchema = z
    .object({
        environment: z.record(z.string(), z.unknown()),
        address: z.record(z.string(), z.unknown()),
    })
    .strict()

export type ProfileCheckStatus = 'ok' | 'invalid' | 'unread'

export interface ProfileCheckItem {
    key: string
    section: SectionName
    status: ProfileCheckStatus
    value?: ParameterValue
    /** invalid — в чём значение не подходит под профиль. */
    issue?: ValueIssue
    /** unread — почему не прочитано (нет регистра, нет ответа). */
    error?: ErrorPayload
}

export interface ProfileCheckProgress {
    done: number
    total: number
}

export type ProfileCheckStreamEvent =
    | { type: 'progress'; progress: ProfileCheckProgress }
    | { type: 'done'; items: ProfileCheckItem[]; cancelled: boolean }
    | { type: 'error'; error: ErrorPayload }

export interface PreparedCheck {
    env: ProjectEnvironment
    device: AttachedDevice
}

/**
 * Проверки до открытия порта: настройки линии и адрес, протокол есть в профиле, порт не занят открытым проектом.
 * busyResources — порты и адаптеры, которые держит открытый проект.
 */
export function prepareProfileCheck(profile: Profile, input: unknown, busyResources: Set<string>): PreparedCheck {
    const req = ProfileCheckRequestSchema.parse(input)
    const parsed = EnvironmentSchema.safeParse({ ...req.environment, id: randomUUID() })
    if (!parsed.success) {
        throw new AppError('schema', 'Настройки подключения не прошли проверку', {}, formatZodIssues(parsed.error, req.environment))
    }
    const env = parsed.data
    if (!profileSupportsEnvironment(profile, env)) {
        throw new AppError('bad-request', `Профиль не поддерживает ${PROTOCOL_INFO[env.kind].label}`)
    }
    const address = parseDeviceAddress(env.kind, req.address)
    if (!address) throw new AppError('bad-request', 'Неверный адрес устройства')
    const resource = getLinkResource(env.link)
    if (resource && busyResources.has(resource)) {
        throw new AppError('conflict', 'Порт занят открытым проектом — отключите связь в проекте или закройте его', {
            reason: 'port-busy',
        })
    }
    const device: AttachedDevice = {
        id: randomUUID(),
        name: profile.model,
        enabled: true,
        protocols: [env.kind],
        address,
        position: { x: 0, y: 0 },
        profileRef: `${profile.code}@${profile.version}`,
        discovery: { method: 'manual', at: new Date().toISOString() },
        values: {},
        notes: '',
        favorites: [],
    }
    return { env, device }
}

export async function runProfileCheck(
    profile: Profile,
    { env, device }: PreparedCheck,
    signal: AbortSignal,
    onProgress: (progress: ProfileCheckProgress) => void
): Promise<ProfileCheckItem[]> {
    const driver = createProtocolDriver(env)
    const dev = new DeviceRuntime(device, profile, env, {
        emit: () => undefined,
        onConfigValueChanged: () => undefined,
        getDriver: () => driver,
    })
    try {
        await driver.start()
        const sectionOf = new Map<string, SectionName>()
        for (const s of SECTION_NAMES) for (const p of profile[s].parameters) sectionOf.set(p.key, s)
        const parameters = dev.getReadableParameters()
        const items: ProfileCheckItem[] = []
        onProgress({ done: 0, total: parameters.length })

        for (let i = 0; i < parameters.length; i += CHUNK) {
            if (signal.aborted) break
            const chunk = parameters.slice(i, i + CHUNK)
            const result = await dev.read(chunk, { priority: 'user', signal })
            const read = Object.keys(result.values).length
            // Ни одного ответа и таймаут — устройство не отвечает: дальше ждать каждого блока незачем
            if (i === 0 && read === 0) {
                const first = Object.values(result.errors)[0]
                if (first && (first.code === 'device-timeout' || first.code === 'link-failed')) throw new AppError(first.code, first.message, first.params)
            }
            for (const p of chunk) {
                const value = result.values[p.key]?.value
                const section = sectionOf.get(p.key) ?? 'configuration'
                if (value === undefined) {
                    items.push({ key: p.key, section, status: 'unread', error: result.errors[p.key] })
                    continue
                }
                // Масштаб и пределы — по вариантам, разрешённым прочитанным (типоразмер, шаг рампы)
                const issue = validateValue(dev.getParameter(p.key) ?? p, value)
                items.push(issue ? { key: p.key, section, status: 'invalid', value, issue } : { key: p.key, section, status: 'ok', value })
            }
            onProgress({ done: Math.min(i + CHUNK, parameters.length), total: parameters.length })
        }
        return items
    } catch (e) {
        if (signal.aborted && isProtocolError(e)) return []
        throw e
    } finally {
        await driver.dispose().catch((e) => log.warn(`Порт не закрылся: ${toErrorPayload(e).message}`))
    }
}
