import { Listeners } from '@core/utils/listeners'

/** Чья линия держит порт: проект и окружение. */
export interface PortOwner {
    projectId: string
    projectName: string
    environmentId: string
}

interface Claim {
    owner: PortOwner
    /** Отдать порт другому проекту: линия-владелец отключается. */
    yieldTo: (taker: PortOwner) => Promise<void>
}

function sameOwner(a: PortOwner, b: PortOwner): boolean {
    return a.projectId === b.projectId && a.environmentId === b.environmentId
}

/**
 * COM-порт и CAN-адаптер (getLinkResource) открывает одна линия на весь сервер,
 * даже если открыто несколько проектов. Порт принадлежит подключённой линии;
 * вторая ждёт освобождения или забирает порт по команде пользователя.
 */
export class PortClaims {
    private readonly claims = new Map<string, Claim>()
    /** Порт отдают этому проекту (takeOver): ждущие линии других проектов не перехватят его на освобождении. */
    private readonly reserved = new Map<string, PortOwner>()
    private readonly released = new Listeners<string>()

    holder(resource: string): PortOwner | null {
        return this.claims.get(resource)?.owner ?? null
    }

    /** null — порт за этой линией; иначе — кто его держит. */
    claim(resource: string, owner: PortOwner, yieldTo: Claim['yieldTo']): PortOwner | null {
        const reservedFor = this.reserved.get(resource)
        if (reservedFor && !sameOwner(reservedFor, owner)) return reservedFor
        const current = this.claims.get(resource)
        if (current && !sameOwner(current.owner, owner)) return current.owner
        this.claims.set(resource, { owner, yieldTo })
        return null
    }

    /** Освобождает порт, если он за этой линией; ждущие линии пробуют подключиться. */
    release(resource: string, owner: PortOwner): void {
        const current = this.claims.get(resource)
        if (!current || !sameOwner(current.owner, owner)) return
        this.claims.delete(resource)
        this.released.emit(resource)
    }

    /** Отключает линию-владельца; после этого порт свободен для taker. */
    async takeOver(resource: string, taker: PortOwner): Promise<void> {
        const current = this.claims.get(resource)
        if (!current || sameOwner(current.owner, taker)) return
        this.reserved.set(resource, taker)
        try {
            await current.yieldTo(taker)
        } finally {
            this.reserved.delete(resource)
        }
        // Владелец не отдал порт сам (ошибка отключения) — снимаем принудительно
        if (this.claims.get(resource) === current) this.claims.delete(resource)
    }

    onRelease(listener: (resource: string) => void): () => void {
        return this.released.add(listener)
    }
}

const KEY = Symbol.for('field-forge.portClaims')
const g = globalThis as unknown as { [KEY]?: PortClaims }

export const portClaims: PortClaims = g[KEY] ?? (g[KEY] = new PortClaims())
