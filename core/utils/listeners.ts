import { createLogger } from '@core/utils/logger'

const log = createLogger('Listeners')

export class Listeners<T> {
    private readonly set = new Set<(value: T) => void>()

    add(listener: (value: T) => void): () => void {
        this.set.add(listener)
        return () => {
            this.set.delete(listener)
        }
    }

    emit(value: T): void {
        for (const listener of Array.from(this.set)) {
            try {
                listener(value)
            } catch (e) {
                log.error('Ошибка в подписчике', e)
            }
        }
    }

    clear(): void {
        this.set.clear()
    }

    get size(): number {
        return this.set.size
    }
}