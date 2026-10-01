import { z } from 'zod'
import {
    AppError,
    CidrSchema,
    MAX_SCAN_HOSTS,
    getAllParameters,
    getCidrHostCount,
    getModbusSpan,
    isReadable,
    iterateCidrHosts,
    parseCidr,
    type DeviceAddress,
    type ModbusAddress,
    type Profile,
} from '@core/models'
import { tcpReachable } from '@core/links'
import { isProtocolError } from '../errors'
import type { IdentificationResult, RequestOptions, ScanCallbacks, ScanFound } from '../types'
import type { ModbusDriver } from './driver'
import type { ModbusEnvironment } from './network'

export const ModbusScanRequestSchema = z
    .object({
        /** RTU: диапазон slaveId. */
        range: z.tuple([z.number().int().min(1).max(247), z.number().int().min(1).max(247)]).optional(),
        /** TCP: подсеть. */
        network: CidrSchema.optional(),
        unitId: z.number().int().min(0).max(255).optional(),
        timeout: z.number().int().min(20).max(10_000).optional(),
        retries: z.number().int().min(0).max(3).optional(),
        concurrency: z.number().int().min(1).max(100).optional(),
    })
    .strict()
    .refine((r) => !r.range || r.range[0] <= r.range[1], { message: 'Начало диапазона больше конца', path: ['range'] })

export type ModbusScanRequest = z.infer<typeof ModbusScanRequestSchema>

const NOT_IDENTIFIED: IdentificationResult = { method: null, identity: null, candidates: [] }

/** Адрес проверки присутствия: самый частый адрес параметра статуса в каталоге. */
export function buildProbeAddresses(profiles: Profile[], kind: ModbusEnvironment['kind']): ModbusAddress[] {
    const counts = new Map<string, { address: ModbusAddress; count: number }>()
    for (const p of profiles) {
        if (!p.protocols.includes(kind) || !p.status) continue
        const param = getAllParameters(p).find((x) => x.key === p.status?.source)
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
    env: ModbusEnvironment,
    profiles: Profile[],
    request: ModbusScanRequest,
    signal: AbortSignal,
    callbacks: ScanCallbacks = {}
): Promise<ScanFound[]> {
    driver.setProbeAddresses(buildProbeAddresses(profiles, env.kind))
    const found: ScanFound[] = []
    const probeTimeout = request.timeout ?? env.scan.timeout

    // Идентификации даём рабочий таймаут: 0x2B у некоторых устройств отвечает медленно
    const identifyOptions: RequestOptions = {
        priority: 'scan',
        signal,
        timeout: Math.max(probeTimeout, env.protocol.timeout),
        retries: 0,
    }

    const identify = async (address: DeviceAddress): Promise<void> => {
        let identification = NOT_IDENTIFIED
        try {
            identification = await driver.identify(address, profiles, identifyOptions)
        } catch (e) {
            if (isStop(e)) throw e
        }
        const item: ScanFound = { address, identification }
        found.push(item)
        callbacks.onFound?.(item)
    }

    // ---------------------------------------------------------------- RTU
    if (env.kind === 'modbus-rtu') {
        const probeOptions: RequestOptions = {
            priority: 'scan',
            signal,
            timeout: probeTimeout,
            retries: request.retries ?? env.scan.retries,
        }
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

    // ---------------------------------------------------------------- TCP
    const probeOptions: RequestOptions = { priority: 'scan', signal, timeout: probeTimeout, retries: 0 }
    const network = request.network ?? env.link.network
    const cidr = parseCidr(network)
    if (!cidr) throw new AppError('bad-request', 'Некорректная подсеть', { network })

    const total = getCidrHostCount(cidr.prefix)
    if (total > MAX_SCAN_HOSTS) {
        throw new AppError('bad-request', `Подсеть слишком большая: ${total} адресов, максимум ${MAX_SCAN_HOSTS}`, {
            total,
            max: MAX_SCAN_HOSTS,
        })
    }

    const hosts = Array.from(iterateCidrHosts(cidr))
    const unitId = request.unitId ?? env.scan.unitId
    const port = env.protocol.port
    const concurrency = Math.min(request.concurrency ?? env.scan.concurrency, hosts.length)
    let next = 0
    let scanned = 0

    const worker = async (): Promise<void> => {
        while (!signal.aborted && next < hosts.length) {
            const host = hosts[next++]
            callbacks.onProgress?.({ total, scanned, found: found.length, current: host })
            try {
                if (await tcpReachable(host, port, probeTimeout, signal)) {
                    const address: DeviceAddress = { host, unitId }
                    await driver.hold(address, async () => {
                        if (await driver.probe(address, probeOptions)) await identify(address)
                    })
                }
            } catch (e) {
                if (isStop(e)) return
            }
            scanned++
            callbacks.onProgress?.({ total, scanned, found: found.length, current: host })
        }
    }

    await Promise.all(Array.from({ length: concurrency }, () => worker()))
    return found
}