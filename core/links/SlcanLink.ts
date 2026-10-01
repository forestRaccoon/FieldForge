import { Listeners } from '@core/utils/listeners'
import { sleep } from '@core/utils/time'
import { LinkError } from './errors'
import { SerialLink } from './SerialLink'
import type { CanFrame, CanLink } from './types'

// =============================================================================
// SLCAN (LAWICEL): CAN через COM-порт USB-CAN адаптера
// =============================================================================
//
// Команды: C — закрыть канал, Sn — скорость, O — открыть.
// Кадры:   t<iii><l><dd..>   T<iiiiiiii><l><dd..>   r/R — remote frame. Конец строки — \r.
// BELL (0x07) — адаптер отверг команду или ошибка.

const BITRATE_COMMANDS: Record<number, string> = {
    10000: 'S0',
    20000: 'S1',
    50000: 'S2',
    100000: 'S3',
    125000: 'S4',
    250000: 'S5',
    500000: 'S6',
    800000: 'S7',
    1000000: 'S8',
}

const COMMAND_GAP_MS = 20

export interface SlcanLinkOptions {
    path: string
    serialBaudRate: number
    bitrate: number
}

function hex(n: number, width: number): string {
    return n.toString(16).toUpperCase().padStart(width, '0')
}

function ascii(text: string): Uint8Array {
    const out = new Uint8Array(text.length)
    for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0x7f
    return out
}

export function parseSlcanFrame(line: string): CanFrame | null {
    const t = line[0]
    if (t !== 't' && t !== 'T' && t !== 'r' && t !== 'R') return null
    const extended = t === 'T' || t === 'R'
    const rtr = t === 'r' || t === 'R'
    const idLen = extended ? 8 : 3
    if (line.length < 2 + idLen) return null

    const id = parseInt(line.slice(1, 1 + idLen), 16)
    const dlc = parseInt(line[1 + idLen], 16)
    if (Number.isNaN(id) || Number.isNaN(dlc) || dlc > 8) return null

    const data = new Uint8Array(rtr ? 0 : dlc)
    if (!rtr) {
        const start = 2 + idLen
        if (line.length < start + dlc * 2) return null
        for (let i = 0; i < dlc; i++) {
            const b = parseInt(line.slice(start + i * 2, start + i * 2 + 2), 16)
            if (Number.isNaN(b)) return null
            data[i] = b
        }
    }
    // Хвост строки может содержать метку времени — игнорируется
    return { id, extended, rtr, data }
}

export function formatSlcanFrame(frame: CanFrame): string {
    if (frame.data.length > 8) throw new LinkError('write-failed', 'Кадр CAN длиннее 8 байт')
    const type = frame.extended ? (frame.rtr ? 'R' : 'T') : frame.rtr ? 'r' : 't'
    const id = frame.extended ? hex(frame.id & 0x1fffffff, 8) : hex(frame.id & 0x7ff, 3)
    let s = `${type}${id}${frame.data.length}`
    if (!frame.rtr) for (const b of frame.data) s += hex(b, 2)
    return `${s}\r`
}

export class SlcanLink implements CanLink {
    private readonly serial: SerialLink
    private readonly bitrateCommand: string
    private channelOpen = false
    private initializing = false
    private rx = ''
    private readonly frameListeners = new Listeners<CanFrame>()
    private readonly busErrorListeners = new Listeners<string>()

    constructor(readonly options: SlcanLinkOptions) {
        const command = BITRATE_COMMANDS[options.bitrate]
        if (!command) throw new LinkError('open-failed', `Скорость CAN ${options.bitrate} не поддерживается SLCAN`)
        this.bitrateCommand = command
        this.serial = new SerialLink({
            path: options.path,
            baudRate: options.serialBaudRate,
            dataBits: 8,
            parity: 'none',
            stopBits: 1,
        })
        this.serial.onData((chunk) => this.handleData(chunk))
        this.serial.onClose(() => {
            this.channelOpen = false
        })
    }

    async open(): Promise<void> {
        if (this.isOpen()) return
        await this.serial.open()
        this.initializing = true
        try {
            // Канал мог остаться открытым после прошлого сеанса; BELL в ответ на C при закрытом канале — норма
            await this.command('C')
            await this.command(this.bitrateCommand)
            await this.command('O')
            this.channelOpen = true
        } catch (e) {
            await this.serial.close()
            throw e
        } finally {
            this.initializing = false
        }
    }

    async close(): Promise<void> {
        if (this.serial.isOpen()) await this.command('C').catch(() => undefined)
        this.channelOpen = false
        await this.serial.close()
    }

    isOpen(): boolean {
        return this.channelOpen && this.serial.isOpen()
    }

    send(frame: CanFrame): Promise<void> {
        if (!this.isOpen()) return Promise.reject(new LinkError('not-open', `Адаптер ${this.options.path} не открыт`))
        return this.serial.write(ascii(formatSlcanFrame(frame)))
    }

    onFrame(listener: (frame: CanFrame) => void): () => void {
        return this.frameListeners.add(listener)
    }

    onBusError(listener: (message: string) => void): () => void {
        return this.busErrorListeners.add(listener)
    }

    onClose(listener: (error: LinkError) => void): () => void {
        return this.serial.onClose(listener)
    }

    describe(): string {
        return `${this.options.path} (SLCAN) @ ${this.options.bitrate / 1000} kbit/s`
    }

    private async command(cmd: string): Promise<void> {
        await this.serial.write(ascii(`${cmd}\r`))
        await sleep(COMMAND_GAP_MS)
    }

    private handleData(chunk: Uint8Array): void {
        let text = this.rx
        for (const b of chunk) text += String.fromCharCode(b)

        if (text.includes('\x07')) {
            text = text.replace(/\x07/g, '')
            if (this.channelOpen && !this.initializing) this.busErrorListeners.emit('Адаптер SLCAN сообщил об ошибке')
        }

        const lines = text.split('\r')
        this.rx = lines.pop() ?? ''
        if (this.rx.length > 64) this.rx = '' // мусор без конца строки

        for (const line of lines) {
            const frame = parseSlcanFrame(line)
            if (frame) this.frameListeners.emit(frame)
        }
    }
}