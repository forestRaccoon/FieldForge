import {
    getAttachedDevices,
    getBacnetDevicePort,
    getDeviceAddressKey,
    getDeviceByteOrder,
    profileSupportsEnvironment,
    type AttachedDevice,
    type BacnetIpAddress,
    type DeviceAddress,
    type ParameterValue,
    type Profile,
    type ProfileParameter,
    type Project,
    type ProjectEnvironment,
} from '@core/models'
import type { DatagramEndpoint, VirtualLinks } from '@core/links'
import { decodeFrame, encodeServerFrame, type NpduSource } from '@core/protocols/bacnet/encoding'
import { MBAP_HEADER, buildMbapFrame, buildRtuFrame } from '@core/protocols/modbus/framing'
import { RegisterImage, handleRequest } from '@core/protocols/modbus/slave'
import { BacnetSim } from '@core/simulator/BacnetSim'
import { MemoryByteLink, MemoryDatagramLink } from '@core/simulator/links'
import { SimDevice } from '@core/simulator/SimDevice'
import { bytesToHex, getBaseValue, valuesEqual } from '@core/values'

type Sim = SimDevice | BacnetSim

interface Attached {
    env: ProjectEnvironment
    device: AttachedDevice
    sim: Sim
}

/**
 * Имитация проекта: вместо портов ПК — каналы в памяти, за устройства отвечают имитаторы по их профилям.
 * Драйверы, опрос, проверки записи и опознание работают те же, что с оборудованием.
 */
export class ProjectSimulation {
    /** Записанные в имитаторы настройки (на настоящих устройствах их нет): устройство → параметр → значение. */
    written: Record<string, Record<string, ParameterValue>> = {}
    /** Имитатор живёт, пока устройство есть в проекте: отсоединённое от линии не теряет записанное. */
    private readonly sims = new Map<string, Sim>()
    private attached: Attached[] = []

    /** off — линии, которые были отключены до имитации: после неё они такими и останутся. */
    constructor(readonly off: ReadonlySet<string>) {}

    /** Кто сейчас на линиях и по каким адресам. Новое устройство начинает со значений проекта. */
    sync(project: Project, lines: Map<string, string>, profiles: Map<string, Profile>): void {
        this.attached = project.environments.flatMap((env) =>
            getAttachedDevices(project, lines, env.id).flatMap((device) => {
                const profile = device.profileRef ? profiles.get(device.profileRef) : undefined
                return profile && profileSupportsEnvironment(profile, env) ? [{ env, device, sim: this.simOf(env, device, profile) }] : []
            })
        )
        const ids = new Set(project.devices.map((d) => d.id))
        for (const id of [...this.sims.keys()]) {
            if (ids.has(id)) continue
            this.sims.delete(id)
            const { [id]: _removed, ...rest } = this.written
            this.written = rest
        }
    }

    private simOf(env: ProjectEnvironment, device: AttachedDevice, profile: Profile): Sim {
        const current = this.sims.get(device.id)
        if (env.kind !== 'bacnet-ip') {
            if (current instanceof SimDevice && current.profile === profile) return current
            return this.start(device.id, new SimDevice(profile, new RegisterImage(), device.values, getDeviceByteOrder(device, profile)))
        }
        const config = { instance: (device.address as BacnetIpAddress).deviceInstance, name: device.name, profile: device.profileRef, objects: [] }
        if (current instanceof BacnetSim && current.profile === profile) {
            current.config = config
            return current
        }
        return this.start(device.id, new BacnetSim(config, profile, device.values))
    }

    private start(deviceId: string, sim: Sim): Sim {
        sim.applyStatus(false, false)
        this.sims.set(deviceId, sim)
        // Сменилась модель — записанное относилось к прежней
        this.written = { ...this.written, [deviceId]: {} }
        return sim
    }

    /** Имитатор устройства, подключённого к линии. */
    get(deviceId: string): Sim | null {
        return this.attached.find((a) => a.device.id === deviceId)?.sim ?? null
    }

    /** Совпавшее с проектом не запоминается: на настоящем устройстве менять нечего. */
    record(device: AttachedDevice, parameters: ProfileParameter[], values: Record<string, ParameterValue>): void {
        const next = { ...this.written[device.id] }
        for (const p of parameters) {
            if (valuesEqual(p, values[p.key], getBaseValue(p, undefined, device.values[p.key]))) delete next[p.key]
            else next[p.key] = values[p.key]
        }
        this.written = { ...this.written, [device.id]: next }
    }

    /** Каналы линии; адрес без имитатора (нет профиля, чужой адрес) молчит. */
    links(environmentId: string): VirtualLinks {
        const modbus = (address: DeviceAddress, pdu: Uint8Array): Uint8Array | null => {
            const at = this.attached.find(
                ({ env, device }) => env.id === environmentId && getDeviceAddressKey(device.address, env) === getDeviceAddressKey(address, env)
            )
            return at?.sim instanceof SimDevice ? handleRequest(at.sim.image, pdu).pdu : null
        }
        return {
            serial: () =>
                new MemoryByteLink((frame) => {
                    const pdu = modbus({ slaveId: frame[0] }, frame.subarray(1, -2))
                    return pdu && buildRtuFrame(frame[0], pdu)
                }),
            tcp: (host, port) =>
                new MemoryByteLink((frame) => {
                    const pdu = modbus({ host, port, unitId: frame[6] }, frame.subarray(MBAP_HEADER))
                    return pdu && buildMbapFrame((frame[0] << 8) | frame[1], frame[6], pdu)
                }),
            udp: () =>
                new MemoryDatagramLink((data, to) => {
                    const frame = decodeFrame(data)
                    if (frame?.apdu.type !== 'confirmed-request') return null
                    const route = frame.destination
                    const at = this.attached.find(({ env, device }) => env.id === environmentId && isBacnetTarget(device.address, env, to, route))
                    return at?.sim instanceof BacnetSim ? encodeServerFrame(at.sim.handle(frame.apdu), route ?? undefined) : null
                }),
        }
    }
}

/** Запрос адресован этому устройству: IP и порт, за маршрутизатором — ещё сеть и MAC. */
function isBacnetTarget(address: DeviceAddress, env: ProjectEnvironment, to: DatagramEndpoint, route: NpduSource | null): boolean {
    if (env.kind !== 'bacnet-ip') return false
    const a = address as BacnetIpAddress
    if (a.host !== to.host || getBacnetDevicePort(a, env) !== to.port) return false
    if (!a.route || !route) return !a.route && !route
    return a.route.network === route.network && a.route.mac.toLowerCase() === bytesToHex(route.mac, '').toLowerCase()
}
