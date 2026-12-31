// =============================================================================
// ГЕОМЕТРИЯ СХЕМЫ (общая для сервера и браузера)
// =============================================================================
//
// Размеры узлов фиксированы: так сервер может расставить найденные устройства,
// а браузер — отклонить перемещение, при котором узлы накладываются.

export interface Point {
    x: number
    y: number
}

export interface Rect extends Point {
    w: number
    h: number
}

export const GRID = 24
export const DEVICE_SIZE = { w: 216, h: 120 }
export const HOST_PORT_W = 150
export const HOST_MIN_W = 264
export const HOST_H = 136
/** Минимальный зазор между узлами. */
export const NODE_GAP = 16
/** Сколько устройств в одном «этаже» при авторасстановке. */
export const ROW_LIMIT = 6
/**
 * Отступы рамки линии от её устройств. Снизу — шина проводов под портами (порт + 28 px) и под ней подпись линии:
 * сверху её пересекал бы провод от ПК, а под шину провода не заходят.
 */
export const BAND_PAD = { x: 16, top: 16, bottom: 60 }
/** Сколько избранных параметров показывает карточка устройства; их читает фоновый опрос вместе со статусом. */
export const CARD_FAVORITES = 3

export const NOTE_WIDTH = 224

/**
 * Оценка высоты комментария по тексту (сервер не знает реальной вёрстки).
 * shortcut: ~30 символов в строке и 20 px на строку; браузер проверяет по фактическому размеру.
 */
export function noteHeight(text: string): number {
    const lines = text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 30)), 0)
    return 20 + 20 * lines
}

export function hostWidth(ports: number): number {
    return Math.max(HOST_MIN_W, ports * HOST_PORT_W + 32)
}

export function snap(v: number): number {
    return Math.round(v / GRID) * GRID
}

export function rectsOverlap(a: Rect, b: Rect, gap = NODE_GAP): boolean {
    return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
}

export function isFree(rect: Rect, occupied: readonly Rect[]): boolean {
    return occupied.every((o) => !rectsOverlap(rect, o))
}

/** Ближайшее к желаемой точке свободное место (обход по расширяющимся квадратам сетки). */
export function findFreeSpot(occupied: readonly Rect[], wanted: Point, size = DEVICE_SIZE): Point {
    const start = { x: snap(wanted.x), y: snap(wanted.y) }
    for (let r = 0; r < 200; r++) {
        for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
                if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
                const p = { x: start.x + dx * GRID, y: start.y + dy * GRID }
                if (isFree({ ...p, ...size }, occupied)) return p
            }
        }
    }
    return start
}

/**
 * Места для count устройств «этажами» по ROW_LIMIT в ряд под точкой origin.
 * Занятые места пропускаются, выданные сразу считаются занятыми.
 */
export function placeInRows(occupied: readonly Rect[], origin: Point, count: number, size = DEVICE_SIZE): Point[] {
    const taken = [...occupied]
    const out: Point[] = []
    const stepX = size.w + GRID * 2
    const stepY = size.h + GRID * 3
    for (let slot = 0; out.length < count && slot < 10_000; slot++) {
        const p = { x: origin.x + (slot % ROW_LIMIT) * stepX, y: origin.y + Math.floor(slot / ROW_LIMIT) * stepY }
        const rect = { ...p, ...size }
        if (!isFree(rect, taken)) continue
        taken.push(rect)
        out.push(p)
    }
    return out
}
