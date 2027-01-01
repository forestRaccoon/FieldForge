import { BENCH_FORMAT_WORDS, isBitArea, type BenchFormat, type BenchPoll, type BenchPointState, type ParameterType } from '@core/models'
// Напрямую, не через @core/protocols: индекс протоколов тянет serialport, ему не место в браузере
import { decodeRegisters, encodeRegisters } from '@core/protocols/modbus/registers'

const TYPES: Record<BenchFormat, ParameterType> = {
    u16: { kind: 'int', size: 2, signed: false },
    s16: { kind: 'int', size: 2, signed: true },
    hex: { kind: 'int', size: 2, signed: false },
    bin: { kind: 'int', size: 2, signed: false },
    u32: { kind: 'int', size: 4, signed: false },
    s32: { kind: 'int', size: 4, signed: true },
    f32: { kind: 'float', size: 4, format: 'ieee754' },
    f64: { kind: 'float', size: 8, format: 'ieee754' },
}

type Poll = Pick<BenchPoll, 'area' | 'start' | 'count' | 'format' | 'byteOrder'>

/** Ячейка таблицы опроса: адрес первого регистра, текст значения, сколько регистров заняло. */
export interface BenchCell {
    address: number
    text: string
    words: number
}

const floatText = (v: number, digits: number) => (Number.isFinite(v) ? String(Number(v.toPrecision(digits))) : String(v))

/** Одно значение формата из слов регистров. */
export function formatWords(words: number[], poll: Pick<BenchPoll, 'format' | 'byteOrder'>): string {
    switch (poll.format) {
        case 'hex':
            return `0x${words[0].toString(16).toUpperCase().padStart(4, '0')}`
        case 'bin':
            return words[0].toString(2).padStart(16, '0').replace(/(\d{4})(?=\d)/g, '$1 ')
        default: {
            const v = decodeRegisters(words, TYPES[poll.format], poll.byteOrder)
            if (typeof v !== 'number') return String(v)
            if (poll.format === 'f32') return floatText(v, 7)
            if (poll.format === 'f64') return floatText(v, 15)
            return String(v)
        }
    }
}

/** Ячейки по опросу; values — прочитанное (null — ещё не читали). Хвост короче формата — «—». */
export function benchCells(poll: Poll, values: number[] | null): BenchCell[] {
    if (isBitArea(poll.area)) {
        return Array.from({ length: poll.count }, (_, i) => ({ address: poll.start + i, text: values ? String(values[i] ?? '') : '', words: 1 }))
    }
    const step = BENCH_FORMAT_WORDS[poll.format]
    const cells: BenchCell[] = []
    for (let i = 0; i < poll.count; i += step) {
        const words = Math.min(step, poll.count - i)
        const chunk = values?.slice(i, i + step) ?? null
        cells.push({ address: poll.start + i, words, text: !chunk ? '' : chunk.length === step ? formatWords(chunk, poll) : '—' })
    }
    return cells
}

/** Введённый текст → слова для записи (катушка — [0] или [1]); null — не значение этого формата. */
export function parseCellInput(text: string, poll: Pick<BenchPoll, 'area' | 'format' | 'byteOrder'>): number[] | null {
    const s = text.trim().replace(/[\s_]/g, '')
    if (isBitArea(poll.area)) return s === '1' ? [1] : s === '0' ? [0] : null
    let n: number
    if (poll.format === 'hex') {
        if (!/^(0x)?[0-9a-f]{1,4}$/i.test(s)) return null
        n = parseInt(s.replace(/^0x/i, ''), 16)
    } else if (poll.format === 'bin') {
        if (!/^[01]{1,16}$/.test(s)) return null
        n = parseInt(s, 2)
    } else {
        n = Number(s.replace(',', '.'))
        if (s === '' || !Number.isFinite(n)) return null
    }
    try {
        return encodeRegisters(n, TYPES[poll.format], poll.byteOrder, BENCH_FORMAT_WORDS[poll.format])
    } catch {
        return null
    }
}

// =============================================================================
// BACNET
// =============================================================================

/** Частые BACnetEngineeringUnits: [ru, en]. 95 — no-units. */
const UNITS: Record<number, [string, string]> = {
    2: ['мА', 'mA'],
    3: ['А', 'A'],
    4: ['Ом', 'Ω'],
    5: ['В', 'V'],
    6: ['кВ', 'kV'],
    17: ['кДж', 'kJ'],
    18: ['Вт·ч', 'Wh'],
    19: ['кВт·ч', 'kWh'],
    27: ['Гц', 'Hz'],
    29: ['% вл.', '%RH'],
    30: ['мм', 'mm'],
    31: ['м', 'm'],
    37: ['лк', 'lx'],
    39: ['кг', 'kg'],
    44: ['кг/ч', 'kg/h'],
    47: ['Вт', 'W'],
    48: ['кВт', 'kW'],
    49: ['МВт', 'MW'],
    53: ['Па', 'Pa'],
    54: ['кПа', 'kPa'],
    55: ['бар', 'bar'],
    62: ['°C', '°C'],
    63: ['K', 'K'],
    64: ['°F', '°F'],
    70: ['сут', 'd'],
    71: ['ч', 'h'],
    72: ['мин', 'min'],
    73: ['с', 's'],
    74: ['м/с', 'm/s'],
    80: ['м³', 'm³'],
    82: ['л', 'l'],
    85: ['м³/с', 'm³/s'],
    87: ['л/с', 'l/s'],
    88: ['л/мин', 'l/min'],
    90: ['°', '°'],
    96: ['ppm', 'ppm'],
    98: ['%', '%'],
    104: ['об/мин', 'rpm'],
    121: ['K', 'K'],
    124: ['мВ', 'mV'],
    126: ['МДж', 'MJ'],
    133: ['гПа', 'hPa'],
    134: ['мбар', 'mbar'],
    135: ['м³/ч', 'm³/h'],
    136: ['л/ч', 'l/h'],
}

/** Единица точки; неизвестный код — номером. */
export function bacnetUnitText(code: number | null | undefined, locale: string): string {
    if (code == null || code === 95) return ''
    const unit = UNITS[code]
    if (unit) return unit[locale === 'en' ? 1 : 0]
    return locale === 'en' ? `unit ${code}` : `ед. ${code}`
}

/** presentValue для показа: REAL — 7 значащих цифр, у binary-объектов — с active/inactive. */
export function bacnetValueText(s: Pick<BenchPointState, 'value' | 'type'>, objectType: number): string {
    const { value, type } = s
    if (type === 'null') return 'NULL'
    if (value === null) return '—'
    if (typeof value === 'boolean') return value ? 'true' : 'false'
    if (typeof value === 'string') return value
    if (type === 'real') return floatText(value, 7)
    if (type === 'double') return floatText(value, 15)
    if (type === 'enumerated' && [3, 4, 5].includes(objectType) && (value === 0 || value === 1)) return value ? '1 (active)' : '0 (inactive)'
    return String(value)
}
