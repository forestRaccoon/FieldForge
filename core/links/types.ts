import type { LinkError } from './errors'

/** Поток байтов: COM-порт, TCP. Границы кадров определяет протокол. */
export interface ByteLink {
    open(): Promise<void>
    /** Закрытие по нашей инициативе не вызывает onClose. */
    close(): Promise<void>
    isOpen(): boolean
    write(data: Uint8Array): Promise<void>
    onData(listener: (chunk: Uint8Array) => void): () => void
    /** Соединение закрылось само: выдернут адаптер, разрыв TCP. */
    onClose(listener: (error: LinkError) => void): () => void
    describe(): string
}

export interface DatagramEndpoint {
    host: string
    port: number
}

/** Датаграммы: UDP (BACnet/IP). Один сокет — много адресатов, есть широковещание. */
export interface DatagramLink {
    open(): Promise<void>
    close(): Promise<void>
    isOpen(): boolean
    send(data: Uint8Array, to: DatagramEndpoint): Promise<void>
    onMessage(listener: (data: Uint8Array, from: DatagramEndpoint) => void): () => void
    onClose(listener: (error: LinkError) => void): () => void
    describe(): string
}

/** Каналы в памяти вместо портов ПК: драйвер работает как обычно, отвечают имитаторы (режим «Имитация»). */
export interface VirtualLinks {
    serial(): ByteLink
    tcp(host: string, port: number): ByteLink
    udp(): DatagramLink
}

export interface CanFrame {
    /** 11 бит (стандартный) или 29 бит (расширенный). */
    id: number
    extended: boolean
    /** Remote frame: данных нет, длина — data.length. */
    rtr: boolean
    /** До 8 байт (CAN 2.0). */
    data: Uint8Array
}

/** Шина CAN через адаптер: SLCAN (COM-порт), SocketCAN, позже PCAN. */
export interface CanLink {
    open(): Promise<void>
    close(): Promise<void>
    isOpen(): boolean
    send(frame: CanFrame): Promise<void>
    onFrame(listener: (frame: CanFrame) => void): () => void
    /** Ошибки шины (error frame, bus-off): связь с адаптером есть, но кадры могут не доходить. */
    onBusError(listener: (message: string) => void): () => void
    onClose(listener: (error: LinkError) => void): () => void
    describe(): string
}