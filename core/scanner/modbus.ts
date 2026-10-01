import {
    AppError,
    MAX_SCAN_HOSTS,
    getCidrHostCount,
    getModbusSpan,
    isReadable,
    iterateCidrHosts,
    parseCidr,
    type DeviceAddress,
    type ModbusAddress,
    type Profile,
    type ProjectEnvironment,
} from '@core/models'
import { isProtocolError, type RequestOptions } from '@core/protocols'
import type { ModbusDriver } from '@core/protocols/modbus'
import { identifyModbusDevice, type IdentificationResult } from '@core/identification'
import { createLogger } from '@core/utils/logger'
import { tcpReachable } from './tcpReachable'

const log = createLogger('ModbusScanner')

export interface ScanRequest {
    range?: [number, number]
    network?: string
    unitId?: number
    timeout?: number
    retries?: number
    concurrency?: number
}

export interface ScanFound {
    address: DeviceAddress
    identification: IdentificationResult
}

export interface ScanProgress {
    total: number
    scanned: number
    found: number
    current: string
}

export interface ScanCallbacks {
    onProgress?: (progress: ScanProgress) => void
    onFound?: (found: ScanFound) => void
}

const NOT_IDENTIFIED: IdentificationResult = { method: null, identity: null, candidates: [] }

/**
 * Адрес проверки присутствия: самый частый адрес параметра статуса в каталоге.
 * Устройство без такого адреса ответит исключением — это тоже «есть».
 */
export function buildProbeAddresses(profiles: Profile[], kind: ProjectEnvironment['kind']): ModbusAddress[] {
    const counts = new Map<string, { address: ModbusAddress; count: number }>()
    for (const p of profiles) {
        if (!p.protocols.includes(kind) || !p.status) continue
        const param = [...p.configuration.parameters, ...p.monitoring.parameters, ...p.communication.parameters].find(
            (x) => x.key === p.status?.source
        )
        const address = param?.address.modbus
        if (!param || !address || !isReadable(param) || getModbusSpan(address.area, param.type) === null) continue
        const key = `${address.area}:${address.register}`
        const entry = counts.get(key) ?? { address, count: 0 }
        entry.count++
        counts.set(key, entry)
    }
    const best = Array.from(counts.values()).sort((a, b) => b.count - a.count)[0]
    return [best ? best.address : { area: 'holding', register: 0 }]
}

function isStop(e: unknown): boolean {
    return isProtocolError(e, 'aborted') || isProtocolError(e, 'closed')
}

export async function scanModbus(
    driver: ModbusDriver,
    env: ProjectEnvironment,
    profiles: Profile[],
    request: ScanRequest,
    signal: AbortSignal,
    callbacks: ScanCallbacks = {}
): Promise<ScanFound[]> {
    driver.setProbeAddresses(buildProbeAddresses(profiles, env.kind))
    const found: ScanFound[] = []
    const probeOptions: RequestOptions = {
        priority: 'scan',
        signal,
        timeout: request.timeout ?? env.scan.timeout,
        retries: request.retries ?? (env.kind === 'modbus-rtu' ? env.scan.retries : 0),
    }
    // Идентификации даём рабочий таймаут: 0x2B у некоторых устройств отвечает медленно
    const identifyOptions: RequestOptions = {
        priority: 'scan',
        signal,
        timeout: Math.max(probeOptions.timeout ?? 0, env.protocol.timeout),
        retries: 0,
    }

    const identify = async (address: DeviceAddress): Promise<void> => {
        let identification = NOT_IDENTIFIED
        try {
            identification = await identifyModbusDevice(driver, address, profiles, identifyOptions)
        } catch (e) {
            if (isStop(e)) throw e
            log.debug(`Идентификация не удалась: ${(e as Error).message}`)
        }
        const item = { address, identification }
        found.push(item)
        callbacks.onFound?.(item)
    }

    if (env.kind === 'modbus-rtu') {
        const [from, to] = request.range ?? env.scan.range
        const total = to - from + 1
        let scanned = 0
        try {
            for (let slaveId = from; slaveId <= to && !signal.aborted; slaveId++) {
                callbacks.onProgress?.({ total, scanned, found: found.length, current: String(slaveId) })
                const address: DeviceAddress = { slaveId }
                if (await driver.probe(address, probeOptions)) await identify(address)
                scanned++
                callbacks.onProgress?.({ total, scanned, found: found.length, current: String(slaveId) })
            }
        } catch (e) {
            if (!isStop(e)) throw e
        }
        return found
    }

    // --- TCP ---
    const cidr = parseCidr(request.network ?? env.link.network)
    if (!cidr) throw new AppError('bad-request', 'Некорректная подсеть', { network: request.network ?? env.link.network })
    const total = getCidrHostCount(cidr.prefix)
    if (total > MAX_SCAN_HOSTS) {
        throw new AppError('bad-request', `Подсеть слишком большая: ${total} адресов, максимум ${MAX_SCAN_HOSTS}`, {
            total,
            max: MAX_SCAN_HOSTS,
        })
    }

    const hosts = Array.from(iterateCidrHosts(cidr))
    const unitId = request.unitId ?? env.scan.unitId
    const port = env.link.port
    const connectTimeout = request.timeout ?? env.scan.timeout
    let next = 0
    let scanned = 0

    const worker = async (): Promise<void> => {
        while (!signal.aborted && next < hosts.length) {
            const host = hosts[next++]
            callbacks.onProgress?.({ total, scanned, found: found.length, current: host })
            try {
                if (await tcpReachable(host, port, connectTimeout, signal)) {
                    const address: DeviceAddress = { host, unitId }
                    await driver.hold(address, async () => {
                        if (await driver.probe(address, probeOptions)) await identify(address)
                    })
                }
            } catch (e) {
                if (isStop(e)) return
                log.debug(`${host}: ${(e as Error).message}`)
            }
            scanned++
            callbacks.onProgress?.({ total, scanned, found: found.length, current: host })
        }
    }

    const concurrency = Math.min(request.concurrency ?? env.scan.concurrency, hosts.length)
    await Promise.all(Array.from({ length: concurrency }, () => worker()))
    return found
}