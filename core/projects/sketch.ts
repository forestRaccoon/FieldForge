import { DEVICE_SIZE, HOST_H, HOST_PORT_W, getDeviceLines, getLineBands, hostWidth, type Project } from '@core/models'

interface Box {
    x: number
    y: number
    w: number
    h: number
}

/** Миниатюра схемы для обложки в списке проектов: узлы и провода в координатах полотна. */
export interface ProjectSketch {
    /** Рамка всех узлов — viewBox рисунка. */
    box: Box
    host: Box
    /** Порты ПК: центр по x на нижней кромке, протокол линии. */
    ports: Array<{ x: number; kind: string }>
    /** kind — протокол линии устройства; null — не подключено к ПК. */
    devices: Array<Box & { kind: string | null }>
    wires: Array<{ x1: number; y1: number; x2: number; y2: number; kind: string }>
    /** Рамки линий, как на полотне. */
    bands: Array<Box & { kind: string }>
}

const PAD = 24

/** null — на схеме нет ни одного устройства (обложка по умолчанию). */
export function sketchProject(project: Pick<Project, 'environments' | 'devices' | 'canvas'>): ProjectSketch | null {
    if (project.devices.length === 0) return null
    const { host: at, wires } = project.canvas
    const host = { ...at, w: hostWidth(project.environments.length), h: HOST_H }
    const lines = getDeviceLines(project)
    const kindOf = new Map(project.environments.map((e) => [e.id, e.kind as string]))

    // Как на полотне: порты в ряд вдоль нижней кромки ПК, 16 px от края
    const ports = project.environments.map((e, i) => ({ x: host.x + 16 + i * HOST_PORT_W + HOST_PORT_W / 2, kind: e.kind as string }))
    const portAt = new Map(project.environments.map((e, i) => [e.id, ports[i].x]))
    const devices = project.devices.map((d) => ({
        ...d.position,
        ...DEVICE_SIZE,
        kind: kindOf.get(lines.get(d.id) ?? '') ?? null,
    }))
    const deviceAt = new Map(project.devices.map((d, i) => [d.id, devices[i]]))

    // Конец провода: порт ПК (низ) или середина верхней кромки устройства
    const end = (id: string): { x: number; y: number } | null => {
        const port = portAt.get(id)
        if (port !== undefined) return { x: port, y: host.y + host.h }
        const d = deviceAt.get(id)
        return d ? { x: d.x + d.w / 2, y: d.y } : null
    }
    const sketchWires = wires.flatMap((w) => {
        const [a, b] = [end(w.a), end(w.b)]
        return a && b ? [{ x1: a.x, y1: a.y, x2: b.x, y2: b.y, kind: w.kind as string }] : []
    })

    const positions = new Map(project.devices.map((d) => [d.id, d.position]))
    const bands = getLineBands(project, (id) => positions.get(id)).map(({ environmentId, ...r }) => ({
        ...r,
        kind: kindOf.get(environmentId) ?? '',
    }))

    const rects = [host, ...devices, ...bands]
    const x1 = Math.min(...rects.map((r) => r.x)) - PAD
    const y1 = Math.min(...rects.map((r) => r.y)) - PAD
    const x2 = Math.max(...rects.map((r) => r.x + r.w)) + PAD
    const y2 = Math.max(...rects.map((r) => r.y + r.h)) + PAD
    return { box: { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }, host, ports, devices, wires: sketchWires, bands }
}
