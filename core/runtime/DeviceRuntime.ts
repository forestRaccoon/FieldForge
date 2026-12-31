import {
    AppError,
    buildParameterIndex,
    CARD_FAVORITES,
    decimalsOf,
    getEnvironmentFamily,
    getParameterScale,
    getVariantSourceKeys,
    hasFamilyAddress,
    isReadable,
    matchesStatusCondition,
    profileSupportsEnvironment,
    resolveParameter,
    roundTo,
    SECTION_NAMES,
    type DeviceAddress,
    type ErrorPayload,
    type ParameterEntry,
    type ParameterValue,
    type Profile,
    type ProfileParameter,
    type AttachedDevice,
    type ProjectEnvironment,
    type ProtocolFamily,
    type SectionName,
} from '@core/models'
import {
    isDeviceExceptionError,
    isProtocolError,
    type DeviceTarget,
    type ProtocolDriver,
    type ReadOutcome,
    type RequestOptions,
    type WriteItem,
    type WriteOutcome,
} from '@core/protocols'
import { getBaseValue, valuesEqual } from '@core/values'
import { toErrorPayload } from './errors'
import type {
    DeviceLiveState,
    LinkState,
    LiveValue,
    ProfileState,
    ReadResponse,
    RunState,
    RuntimeEvent,
} from './types'

/** Неудачных обменов подряд до «нет связи». */
const FAILURES_TO_OFFLINE = 2
/** Устройство без связи опрашивается в каждом N-м проходе. */
const OFFLINE_POLL_EVERY = 5

export interface DeviceContext {
    emit(event: RuntimeEvent): void
    /** Прочитанное значение configuration отличается от сохранённого в проекте. */
    onConfigValueChanged(): void
    /** Текущий драйвер окружения (при смене канала он пересоздаётся). */
    getDriver(): ProtocolDriver
}

function sameAddress(a: DeviceAddress, b: DeviceAddress): boolean {
    return JSON.stringify(a) === JSON.stringify(b)
}

function isTransportFailure(e: Error): boolean {
    return isProtocolError(e, 'timeout') || isProtocolError(e, 'link') || isProtocolError(e, 'frame')
}

/** Отмена и отключение — не ошибки параметров, в UI их не показываем. */
function isSilent(e: Error): boolean {
    return isProtocolError(e, 'aborted') || isProtocolError(e, 'closed')
}

export class DeviceRuntime {
    device: AttachedDevice
    readonly profile: Profile | null
    readonly profileState: ProfileState
    /** Идёт запись — фоновые опросы устройство пропускают. */
    writing = 0
    /** Адрес, на который устройство переводится записью connectionRole: значения не сбрасываются. */
    expectedAddress: DeviceAddress | null = null

    private env: ProjectEnvironment
    private readonly index: Map<string, ParameterEntry>
    /** Источник варианта → параметры, масштаб которых от него зависит. */
    private readonly dependents = new Map<string, string[]>()
    private readonly live = new Map<string, LiveValue>()
    /** Счётчик записей по ключу: чтения, начатые до записи, отбрасываются. */
    private readonly epochs = new Map<string, number>()
    /** Счётчик сбросов: ответы на запросы до сброса отбрасываются. */
    private generation = 0
    private link: LinkState = 'unknown'
    private runState: RunState = 'unknown'
    /** Условие аварии профиля (status.fault) выполнено по последнему чтению. */
    private faulted = false
    private writeProgress: DeviceLiveState['writing'] = null
    private lastWrite: DeviceLiveState['lastWrite'] = null
    private progressEmittedAt = 0
    private lastError: ErrorPayload | null = null
    private lastSeenAt: string | null
    private failures = 0
    private offlineSkip = 0
    private lastEmitted = ''

    constructor(
        device: AttachedDevice,
        profile: Profile | null,
        env: ProjectEnvironment,
        private readonly ctx: DeviceContext
    ) {
        this.device = device
        this.env = env
        this.profile = profile
        this.profileState =
            device.profileRef === null
                ? 'none'
                : !profile
                    ? 'missing'
                    : profileSupportsEnvironment(profile, env)
                        ? 'ok'
                        : 'unsupported'
        this.index = profile ? buildParameterIndex(profile) : new Map()
        for (const { parameter } of this.index.values()) {
            for (const source of getVariantSourceKeys([parameter])) {
                this.dependents.set(source, [...(this.dependents.get(source) ?? []), parameter.key])
            }
        }
        this.lastSeenAt = device.lastSeenAt ?? null
    }

    // ===========================================================================
    // СВОЙСТВА
    // ===========================================================================

    get id(): string {
        return this.device.id
    }

    get family(): ProtocolFamily {
        return getEnvironmentFamily(this.env)
    }

    get isActive(): boolean {
        return this.device.enabled && this.profileState === 'ok'
    }

    get run(): RunState {
        return this.runState
    }

    get target(): DeviceTarget {
        if (!this.profile) {
            throw new AppError('device-not-identified', 'Устройству не назначен профиль', { deviceId: this.id })
        }
        return { address: this.device.address, profile: this.profile, overrides: this.device.overrides }
    }

    setEnvironment(env: ProjectEnvironment): void {
        this.env = env
    }

    /** Параметр с вариантом по значениям источников, прочитанным с устройства (или сохранённым в проекте). */
    getParameter(key: string): ProfileParameter | null {
        const p = this.index.get(key)?.parameter
        return p ? resolveParameter(p, (k) => this.sourceValue(k)) : null
    }

    private sourceValue(key: string): number | undefined {
        const value = this.live.get(key)?.value ?? this.device.values[key]
        return typeof value === 'number' ? value : undefined
    }

    /** Источники вариантов, ещё не прочитанные с устройства, читаются первыми: от них зависит масштаб. */
    async readVariantSources(keys: Iterable<string>, options: RequestOptions): Promise<void> {
        const parameters = [...keys].flatMap((k) => {
            const p = this.index.get(k)?.parameter
            return p ? [p] : []
        })
        const missing = getVariantSourceKeys(parameters)
            .filter((k) => !this.live.has(k))
            .map((k) => this.index.get(k)?.parameter)
            .filter((p): p is ProfileParameter => !!p && isReadable(p) && hasFamilyAddress(p, this.family))
        if (missing.length > 0) await this.read(missing, options)
    }

    getSection(key: string): SectionName | null {
        return this.index.get(key)?.section ?? null
    }

    /** Читаемые параметры, у которых есть адрес для протокола окружения. */
    getReadableParameters(section?: SectionName): ProfileParameter[] {
        const profile = this.profile
        if (!profile) return []
        const sections = section ? [section] : SECTION_NAMES
        return sections.flatMap((s) =>
            profile[s].parameters
                .filter((p) => isReadable(p) && hasFamilyAddress(p, this.family))
                .map((p) => this.getParameter(p.key) ?? p)
        )
    }

    /** Параметр статуса; если status нет — первый читаемый параметр (для проверки связи). */
    getStatusParameter(): ProfileParameter | null {
        if (!this.profile) return null
        const source = this.profile.status?.source
        const status = source ? this.getParameter(source) : null
        if (status && isReadable(status) && hasFamilyAddress(status, this.family)) return status
        return this.getReadableParameters('monitoring')[0] ?? this.getReadableParameters()[0] ?? null
    }

    getState(): DeviceLiveState {
        return {
            link: this.link,
            run: this.runState,
            fault: this.faulted,
            writing: this.writeProgress,
            lastWrite: this.lastWrite,
            hasStatus: this.profile?.status !== undefined,
            profileState: this.profileState,
            lastError: this.lastError,
            lastSeenAt: this.lastSeenAt,
        }
    }

    getLastSeenAt(): string | null {
        return this.lastSeenAt
    }

    getLiveValues(): Record<string, LiveValue> {
        return Object.fromEntries(this.live)
    }

    getLiveConfigValues(): Record<string, ParameterValue> {
        const out: Record<string, ParameterValue> = {}
        for (const [key, lv] of this.live) {
            if (this.getSection(key) === 'configuration') out[key] = lv.value
        }
        return out
    }

    // ===========================================================================
    // ИЗМЕНЕНИЯ УСТРОЙСТВА
    // ===========================================================================

    /** Обновление на месте: имя, адрес, enabled, заметки, сохранённые значения. */
    update(next: AttachedDevice): void {
        const prev = this.device
        this.device = next

        if (!sameAddress(prev.address, next.address)) {
            const expected = this.expectedAddress
            this.expectedAddress = null
            // Адрес сменён вручную — по нему может отвечать другое устройство
            if (!expected || !sameAddress(expected, next.address)) this.resetValues()
            this.resetLinkState()
        }

        if (!next.enabled) this.resetLinkState()
        this.emitState()
    }

    resetValues(): void {
        this.generation++
        this.live.clear()
        this.ctx.emit({ type: 'values', deviceId: this.id, values: {}, errors: {}, reset: true })
    }

    /** Связь отключена: состояние неизвестно, прочитанные значения остаются. */
    markDisconnected(): void {
        this.resetLinkState()
        this.emitState()
    }

    // ===========================================================================
    // СОБЫТИЯ ШИНЫ (CANopen heartbeat/EMCY, BACnet I-Am)
    // ===========================================================================

    markAlive(): void {
        this.failures = 0
        this.link = 'online'
        this.lastError = null
        this.lastSeenAt = new Date().toISOString()
        this.emitState()
    }

    markOffline(reason: string): void {
        this.link = 'offline'
        this.runState = 'unknown'
        this.lastError = { code: 'device-timeout', message: reason }
        this.emitState()
    }

    markEmergency(code: number, message: string): void {
        this.lastError = { code: 'device-exception', message, params: { exceptionCode: code } }
        this.emitState()
    }

    // ===========================================================================
    // ЧТЕНИЕ
    // ===========================================================================

    async read(parameters: ProfileParameter[], options: RequestOptions): Promise<ReadResponse> {
        await this.readVariantSources(parameters.map((p) => p.key), options)
        parameters = parameters.map((p) => this.getParameter(p.key) ?? p)
        const generation = this.generation
        const epochs = new Map(parameters.map((p) => [p.key, this.epochs.get(p.key) ?? 0]))
        const results = await this.ctx.getDriver().readMany(this.target, parameters, options)
        return this.applyRead(generation, epochs, results)
    }

    async pollStatus(signal: AbortSignal): Promise<void> {
        const status = this.getStatusParameter()
        // Авария и избранное с карточки схемы — тем же запросом, пока устройство отвечает; молчащее только проверяется на связь
        const extra = this.link === 'online' ? [...this.getFaultParameters(), ...this.getCardParameters()] : []
        const parameters = [...new Map([status, ...extra].flatMap((p) => (p ? [[p.key, p] as const] : []))).values()]
        if (parameters.length === 0) return
        await this.read(parameters, { priority: 'status', signal })
    }

    /** Источник аварии; код аварии — только пока она есть, чтобы не занимать шину лишним чтением. */
    private getFaultParameters(): ProfileParameter[] {
        const fault = this.profile?.status?.fault
        if (!fault) return []
        const keys = this.faulted && fault.code ? [fault.source, fault.code] : [fault.source]
        return keys.flatMap((key) => {
            const p = this.getParameter(key)
            return p && isReadable(p) && hasFamilyAddress(p, this.family) ? [p] : []
        })
    }

    /** Первые CARD_FAVORITES избранных, которые устройство может отдать. */
    private getCardParameters(): ProfileParameter[] {
        return this.device.favorites.slice(0, CARD_FAVORITES).flatMap((key) => {
            const p = this.getParameter(key)
            return p && isReadable(p) && hasFamilyAddress(p, this.family) ? [p] : []
        })
    }

    /** Устройство без связи опрашивается реже: молчащие устройства не занимают шину. */
    shouldPollStatus(): boolean {
        if (this.link !== 'offline') {
            this.offlineSkip = 0
            return true
        }
        this.offlineSkip = (this.offlineSkip + 1) % OFFLINE_POLL_EVERY
        return this.offlineSkip === 0
    }

    private applyRead(
        generation: number,
        epochs: Map<string, number>,
        results: Map<string, ReadOutcome>
    ): ReadResponse {
        const response: ReadResponse = { values: {}, errors: {} }
        if (generation !== this.generation) return response

        const at = new Date().toISOString()
        const statusKey = this.profile?.status?.source
        const faultKey = this.profile?.status?.fault?.source
        let responded = false
        let transportError: Error | null = null
        let configChanged = false
        const scalesBefore = this.dependentScales(results.keys())

        for (const [key, outcome] of results) {
            // Чтение начато до записи этого параметра — значение устарело
            if ((this.epochs.get(key) ?? 0) !== epochs.get(key)) continue

            if (outcome.ok) {
                responded = true
                const lv: LiveValue = { value: outcome.value, at }
                this.live.set(key, lv)
                response.values[key] = lv

                const p = this.getParameter(key)
                if (
                    p &&
                    this.getSection(key) === 'configuration' &&
                    !valuesEqual(p, outcome.value, getBaseValue(p, undefined, this.device.values[key]))
                ) {
                    configChanged = true
                }
                if (typeof outcome.value === 'number') {
                    if (key === statusKey) this.updateRun(outcome.value)
                    if (key === faultKey) this.faulted = matchesStatusCondition(this.profile!.status!.fault!, outcome.value)
                }
            } else {
                const e = outcome.error
                // Исключение — устройство на связи, просто не знает адрес
                if (isDeviceExceptionError(e)) responded = true
                else if (isTransportFailure(e)) transportError = e
                if (!isSilent(e)) response.errors[key] = toErrorPayload(e)
            }
        }

        this.rescaleDependents(scalesBefore, response, at)

        if (responded) this.recordSuccess(at)
        else if (transportError) this.recordFailure(transportError)
        this.emitState()

        if (Object.keys(response.values).length > 0 || Object.keys(response.errors).length > 0) {
            this.ctx.emit({ type: 'values', deviceId: this.id, values: response.values, errors: response.errors })
        }
        if (configChanged) this.ctx.onConfigValueChanged()
        return response
    }

    /** Масштабы параметров, зависящих от прочитанных источников, — до применения новых значений. */
    private dependentScales(keys: Iterable<string>): Map<string, number> {
        const scales = new Map<string, number>()
        for (const source of keys) {
            for (const key of this.dependents.get(source) ?? []) {
                const p = this.getParameter(key)
                if (p) scales.set(key, getParameterScale(p))
            }
        }
        return scales
    }

    /**
     * Источник сменился (другой шаг рампы, другие единицы) — то же сырое значение на устройстве означает другое.
     * Уже прочитанные значения пересчитываются, чтобы до следующего чтения не показывать неверные числа.
     */
    private rescaleDependents(before: Map<string, number>, response: ReadResponse, at: string): void {
        for (const [key, oldScale] of before) {
            const p = this.getParameter(key)
            const lv = this.live.get(key)
            if (!p || !lv || typeof lv.value !== 'number') continue
            const scale = getParameterScale(p)
            if (scale === oldScale) continue
            const next: LiveValue = { value: roundTo((lv.value / oldScale) * scale, decimalsOf(scale)), at }
            this.live.set(key, next)
            response.values[key] = next
        }
    }

    private updateRun(value: number): void {
        const status = this.profile?.status
        if (!status) return
        this.runState = matchesStatusCondition(status, value) ? 'running' : 'stopped'
    }

    // ===========================================================================
    // ЗАПИСЬ
    // ===========================================================================

    /** Ключи помечаются до записи: чтения, начатые раньше, будут отброшены. */
    async write(items: WriteItem[], options: RequestOptions): Promise<Map<string, WriteOutcome>> {
        items = items.map((item) => ({ ...item, parameter: this.getParameter(item.parameter.key) ?? item.parameter }))
        for (const item of items) {
            const key = item.parameter.key
            this.epochs.set(key, (this.epochs.get(key) ?? 0) + 1)
        }
        this.writing++
        this.writeProgress = { done: 0, total: items.length }
        this.emitState()
        const onWritten = () => {
            if (!this.writeProgress) return
            this.writeProgress = { ...this.writeProgress, done: this.writeProgress.done + 1 }
            // Не чаще 5 раз в секунду: длинная пачка не засыпает клиент событиями
            if (Date.now() - this.progressEmittedAt < 200) return
            this.progressEmittedAt = Date.now()
            this.emitState()
        }
        try {
            const results = await this.ctx.getDriver().writeMany(this.target, items, { ...options, onWritten })
            let responded = false
            let transportError: Error | null = null
            for (const r of results.values()) {
                if (r.ok || isDeviceExceptionError(r.error)) responded = true
                else if (isTransportFailure(r.error)) transportError = r.error
            }
            if (responded) this.recordSuccess(new Date().toISOString())
            else if (transportError) this.recordFailure(transportError)
            return results
        } finally {
            this.writing--
            if (this.writing === 0) this.writeProgress = null
            this.emitState()
        }
    }

    /** Итог записи с проверками значений — для отметки на карточке («записано» / число ошибок). */
    markWritten(results: Record<string, { ok: boolean }>): void {
        const all = Object.values(results)
        const ok = all.filter((r) => r.ok).length
        this.lastWrite = { ok, failed: all.length - ok, at: new Date().toISOString() }
        this.emitState()
    }

    // ===========================================================================
    // СВЯЗЬ
    // ===========================================================================

    private resetLinkState(): void {
        this.failures = 0
        this.link = 'unknown'
        this.runState = 'unknown'
        this.faulted = false
        this.lastError = null
    }

    private recordSuccess(at: string): void {
        this.failures = 0
        this.link = 'online'
        this.lastError = null
        this.lastSeenAt = at
    }

    private recordFailure(e: Error): void {
        this.failures++
        this.lastError = toErrorPayload(e)
        if (this.failures >= FAILURES_TO_OFFLINE) {
            this.link = 'offline'
            this.runState = 'unknown'
            this.faulted = false
        }
    }

    /** lastSeenAt меняется на каждом обмене — в сравнение не входит, чтобы не слать событие раз в секунду. */
    private emitState(): void {
        const state = this.getState()
        const { lastSeenAt: _ignored, ...rest } = state
        const key = JSON.stringify(rest)
        if (key === this.lastEmitted) return
        this.lastEmitted = key
        this.ctx.emit({ type: 'device', deviceId: this.id, state })
    }
}