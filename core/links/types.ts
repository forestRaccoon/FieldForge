import type { LinkError } from './errors'

/**
 * Физический канал: поток байтов без знания протокола.
 * Границы кадров определяет протокол, а не канал.
 */
export interface ByteLink {
    /** Идемпотентно; параллельные вызовы ждут одно открытие. */
    open(): Promise<void>
    /** Идемпотентно. Закрытие по нашей инициативе не вызывает onClose. */
    close(): Promise<void>
    isOpen(): boolean
    /** Завершается, когда данные переданы драйверу ОС. */
    write(data: Uint8Array): Promise<void>
    onData(listener: (chunk: Uint8Array) => void): () => void
    /** Соединение закрылось само: выдернут адаптер, разрыв TCP. */
    onClose(listener: (error: LinkError) => void): () => void
    /** "COM3 @ 19200 8N1", "tcp://192.168.1.10:502" */
    describe(): string
}