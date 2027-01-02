import type { ByteLink, DatagramEndpoint, DatagramLink } from '@core/links'
import { Listeners } from '@core/utils/listeners'

/** Канал в памяти вместо порта ПК. Ответ приходит следующим тиком, как с линии; нет ответа — у драйвера срабатывает обычный таймаут. */
class MemoryLink {
    private opened = false

    async open(): Promise<void> {
        this.opened = true
    }

    async close(): Promise<void> {
        this.opened = false
    }

    isOpen(): boolean {
        return this.opened
    }

    onClose(): () => void {
        return () => undefined
    }

    describe(): string {
        return 'Имитация'
    }

    /** Канал закрыли раньше ответа — ответ пропадает. */
    protected later(emit: () => void): void {
        setImmediate(() => {
            if (this.opened) emit()
        })
    }
}

/** Кадр запроса драйвер пишет целиком, одним куском. */
export class MemoryByteLink extends MemoryLink implements ByteLink {
    private readonly data = new Listeners<Uint8Array>()

    constructor(private readonly answer: (frame: Uint8Array) => Uint8Array | null) {
        super()
    }

    async write(frame: Uint8Array): Promise<void> {
        const reply = this.answer(frame)
        if (reply) this.later(() => this.data.emit(reply))
    }

    onData(listener: (chunk: Uint8Array) => void): () => void {
        return this.data.add(listener)
    }
}

/** Ответ приходит с того адреса, которому отправлен запрос. */
export class MemoryDatagramLink extends MemoryLink implements DatagramLink {
    private readonly messages = new Listeners<{ data: Uint8Array; from: DatagramEndpoint }>()

    constructor(private readonly answer: (data: Uint8Array, to: DatagramEndpoint) => Uint8Array | null) {
        super()
    }

    async send(data: Uint8Array, to: DatagramEndpoint): Promise<void> {
        const reply = this.answer(data, to)
        if (reply) this.later(() => this.messages.emit({ data: reply, from: to }))
    }

    onMessage(listener: (data: Uint8Array, from: DatagramEndpoint) => void): () => void {
        return this.messages.add(({ data, from }) => listener(data, from))
    }
}
