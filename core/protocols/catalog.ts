import { AppError, PROTOCOL_INFO, PROTOCOLS, type EnvironmentKind, type LinkType, type ProjectEnvironment, type ProtocolFamily } from '@core/models'
import { BacnetDriver } from './bacnet/driver'
import { ModbusDriver } from './modbus/driver'
import { isModbusEnvironment } from './modbus/network'
import type { ProtocolDriver } from './types'

// =============================================================================
// КАТАЛОГ ДРАЙВЕРОВ (только сервер)
// =============================================================================
//
// Новый протокол: папка protocols/<имя>/ с драйвером + строка здесь.

type DriverFactory = (env: ProjectEnvironment) => ProtocolDriver

function modbus(env: ProjectEnvironment): ProtocolDriver {
    if (!isModbusEnvironment(env)) throw new Error(`Окружение ${env.kind} не является Modbus`)
    return new ModbusDriver(env)
}

const FACTORIES: Partial<Record<EnvironmentKind, DriverFactory>> = {
    'modbus-rtu': modbus,
    'modbus-tcp': modbus,
    // canopen: (env) => new CanopenDriver(env as CanopenEnvironment),
    'bacnet-ip': (env) => new BacnetDriver(env),
    // 'bacnet-mstp': (env) => new BacnetDriver(env as BacnetMstpEnvironment),
}

export function isProtocolAvailable(kind: EnvironmentKind): boolean {
    return FACTORIES[kind] !== undefined
}

export function createProtocolDriver(env: ProjectEnvironment): ProtocolDriver {
    const factory = FACTORIES[env.kind]
    if (!factory) {
        throw new AppError('protocol-unsupported', `${PROTOCOL_INFO[env.kind].label} пока не поддерживается`, {
            kind: env.kind,
        })
    }
    return factory(env)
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