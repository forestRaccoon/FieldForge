import type { ModbusArea } from '@core/models'
import { FC, MEI_READ_DEVICE_ID } from './constants'

const WRITE_MULTIPLE_COILS = 0x0f
const AREA_BY_FC: Record<number, ModbusArea> = {
    [FC.READ_COILS]: 'coil',
    [FC.READ_DISCRETE_INPUTS]: 'discrete',
    [FC.READ_HOLDING_REGISTERS]: 'holding',
    [FC.READ_INPUT_REGISTERS]: 'input',
}

/**
 * Регистры и биты устройства-сервера. Адрес существует, только если его определили:
 * запрос, задевший неопределённый адрес, получает исключение 02 — как у настоящего устройства.
 */
export class RegisterImage {
    private readonly areas: Record<ModbusArea, Map<number, number>> = {
        coil: new Map(),
        discrete: new Map(),
        holding: new Map(),
        input: new Map(),
    }
    /** Read Device Identification: id объекта → строка; null — функция 0x2B не поддерживается. */
    deviceId: Map<number, string> | null = null

    /** Определяет адреса; уже определённые сохраняют значение. */
    define(area: ModbusArea, start: number, count: number): void {
        const map = this.areas[area]
        for (let a = start; a < start + count; a++) if (!map.has(a)) map.set(a, 0)
    }

    has(area: ModbusArea, address: number): boolean {
        return this.areas[area].has(address)
    }

    /** Значения прежнего образа — для адресов, которые есть в обоих. */
    copyFrom(old: RegisterImage): void {
        for (const [area, map] of Object.entries(this.areas) as Array<[ModbusArea, Map<number, number>]>) {
            for (const address of map.keys()) {
                const value = old.areas[area].get(address)
                if (value !== undefined) map.set(address, value)
            }
        }
    }

    /** null — хотя бы одного адреса нет. */
    read(area: ModbusArea, start: number, count: number): number[] | null {
        const map = this.areas[area]
        const out: number[] = []
        for (let a = start; a < start + count; a++) {
            const v = map.get(a)
            if (v === undefined) return null
            out.push(v)
        }
        return out
    }

    /** Всё или ничего: false — хотя бы одного адреса нет, ничего не записано. */
    write(area: ModbusArea, start: number, values: number[]): boolean {
        const map = this.areas[area]
        for (let i = 0; i < values.length; i++) if (!map.has(start + i)) return false
        values.forEach((v, i) => map.set(start + i, v))
        return true
    }
}

export interface SlaveReply {
    pdu: Uint8Array
    /** Запрос изменил регистры или биты. */
    wrote: boolean
}

/** Ответ сервера на PDU запроса: данные, эхо записи или исключение (01 функция, 02 адрес, 03 значение). */
export function handleRequest(image: RegisterImage, pdu: Uint8Array): SlaveReply {
    const fc = pdu[0]
    const fail = (code: number): SlaveReply => ({ pdu: new Uint8Array([fc | 0x80, code]), wrote: false })
    const u16 = (i: number) => (pdu[i] << 8) | pdu[i + 1]
    const done = (wrote: boolean, ...bytes: number[]): SlaveReply => ({ pdu: new Uint8Array(bytes), wrote })

    switch (fc) {
        case FC.READ_COILS:
        case FC.READ_DISCRETE_INPUTS:
        case FC.READ_HOLDING_REGISTERS:
        case FC.READ_INPUT_REGISTERS: {
            if (pdu.length !== 5) return fail(3)
            const bits = fc === FC.READ_COILS || fc === FC.READ_DISCRETE_INPUTS
            const start = u16(1)
            const count = u16(3)
            if (count < 1 || count > (bits ? 2000 : 125)) return fail(3)
            const values = start + count <= 0x10000 ? image.read(AREA_BY_FC[fc], start, count) : null
            if (!values) return fail(2)
            if (bits) {
                const packed = new Array<number>(Math.ceil(count / 8)).fill(0)
                values.forEach((v, i) => {
                    if (v) packed[i >> 3] |= 1 << (i & 7)
                })
                return done(false, fc, packed.length, ...packed)
            }
            return done(false, fc, count * 2, ...values.flatMap((v) => [v >>> 8, v & 0xff]))
        }

        case FC.WRITE_SINGLE_COIL: {
            if (pdu.length !== 5) return fail(3)
            const value = u16(3)
            if (value !== 0xff00 && value !== 0) return fail(3)
            if (!image.write('coil', u16(1), [value ? 1 : 0])) return fail(2)
            return done(true, ...pdu)
        }

        case FC.WRITE_SINGLE_REGISTER:
            if (pdu.length !== 5) return fail(3)
            if (!image.write('holding', u16(1), [u16(3)])) return fail(2)
            return done(true, ...pdu)

        case WRITE_MULTIPLE_COILS: {
            const count = pdu.length >= 6 ? u16(3) : 0
            if (count < 1 || count > 1968 || pdu[5] !== Math.ceil(count / 8) || pdu.length !== 6 + pdu[5]) return fail(3)
            const bits = Array.from({ length: count }, (_, i) => (pdu[6 + (i >> 3)] >> (i & 7)) & 1)
            if (!image.write('coil', u16(1), bits)) return fail(2)
            return done(true, ...pdu.subarray(0, 5))
        }

        case FC.WRITE_MULTIPLE_REGISTERS: {
            const count = pdu.length >= 6 ? u16(3) : 0
            if (count < 1 || count > 123 || pdu[5] !== count * 2 || pdu.length !== 6 + count * 2) return fail(3)
            const values = Array.from({ length: count }, (_, i) => u16(6 + i * 2))
            if (!image.write('holding', u16(1), values)) return fail(2)
            return done(true, ...pdu.subarray(0, 5))
        }

        case FC.ENCAPSULATED_INTERFACE: {
            if (!image.deviceId || pdu[1] !== MEI_READ_DEVICE_ID) return fail(1)
            if (pdu.length !== 4 || pdu[2] < 1 || pdu[2] > 4) return fail(3)
            const [code, from] = [pdu[2], pdu[3]]
            // Потоковый запрос — объекты своей категории (01 — 0x00–0x02, 02 — до 0x7F, 03 — все) одним ответом, строки короткие;
            // неизвестный начальный объект — с начала, как велит спецификация. 04 — только запрошенный объект.
            const max = [0, 0x02, 0x7f, 0xff][code] ?? 0xff
            const known = image.deviceId.has(from) && from <= max
            const objects = [...image.deviceId].filter(([id]) => (code === 4 ? id === from : id <= max && id >= (known ? from : 0)))
            if (objects.length === 0) return fail(2)
            const body = objects.flatMap(([id, text]) => {
                const bytes = Array.from(text.slice(0, 64), (c) => c.charCodeAt(0) & 0xff)
                return [id, bytes.length, ...bytes]
            })
            // Уровень по самому старшему объекту; 0x80 — отдаёт и объекты по одному (код 04)
            const top = Math.max(...image.deviceId.keys())
            const conformity = 0x80 | (top > 0x7f ? 0x03 : top > 0x02 ? 0x02 : 0x01)
            return done(false, fc, MEI_READ_DEVICE_ID, code, conformity, 0, 0, objects.length, ...body)
        }

        default:
            return fail(1)
    }
}
