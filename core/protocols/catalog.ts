import { AppError, PROTOCOL_INFO, PROTOCOLS, type EnvironmentKind, type LinkType, type ProjectEnvironment, type ProtocolFamily } from '@core/models'
import type { VirtualLinks } from '@core/links'
import { BacnetDriver } from './bacnet/driver'
import { ModbusDriver } from './modbus/driver'
import { isModbusEnvironment } from './modbus/network'
import type { ProtocolDriver } from './types'

// =============================================================================
// КАТАЛОГ ДРАЙВЕРОВ (только сервер)
// =============================================================================
//
// Новый протокол: папка protocols/<имя>/ с драйвером + строка здесь.

/** links — каналы в памяти вместо портов ПК (режим «Имитация»). */
type DriverFactory = (env: ProjectEnvironment, links?: VirtualLinks) => ProtocolDriver

function modbus(env: ProjectEnvironment, links?: VirtualLinks): ProtocolDriver {
    if (!isModbusEnvironment(env)) throw new Error(`Окружение ${env.kind} не является Modbus`)
    return new ModbusDriver(env, links)
}

const FACTORIES: Partial<Record<EnvironmentKind, DriverFactory>> = {
    'modbus-rtu': modbus,
    'modbus-tcp': modbus,
    // canopen: (env) => new CanopenDriver(env as CanopenEnvironment),
    'bacnet-ip': (env, links) => new BacnetDriver(env, links),
    // 'bacnet-mstp': (env) => new BacnetDriver(env as BacnetMstpEnvironment),
}

export function isProtocolAvailable(kind: EnvironmentKind): boolean {
    return FACTORIES[kind] !== undefined
}

export function createProtocolDriver(env: ProjectEnvironment, links?: VirtualLinks): ProtocolDriver {
    const factory = FACTORIES[env.kind]
    if (!factory) {
        throw new AppError('protocol-unsupported', `${PROTOCOL_INFO[env.kind].label} пока не поддерживается`, {
            kind: env.kind,
        })
    }
    return factory(env, links)
}

export interface ProtocolAvailability {
    kind: EnvironmentKind
    family: ProtocolFamily
    link: LinkType
    label: string
    available: boolean
}

export function listProtocols(): ProtocolAvailability[] {
    return PROTOCOLS.map((kind) => ({ kind, ...PROTOCOL_INFO[kind], available: isProtocolAvailable(kind) }))
}