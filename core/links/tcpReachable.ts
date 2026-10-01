import net from 'node:net'

/** Быстрая проверка, открыт ли TCP-порт (для сканирования подсети). */
export function tcpReachable(host: string, port: number, timeoutMs: number, signal?: AbortSignal): Promise<boolean> {
    return new Promise((resolve) => {
        if (signal?.aborted) return resolve(false)
        const socket = new net.Socket()
        let done = false
        const finish = (ok: boolean) => {
            if (done) return
            done = true
            clearTimeout(timer)
            signal?.removeEventListener('abort', onAbort)
            socket.destroy()
            resolve(ok)
        }
        const onAbort = () => finish(false)
        const timer = setTimeout(() => finish(false), timeoutMs)
        signal?.addEventListener('abort', onAbort, { once: true })
        socket.once('error', () => finish(false))
        socket.connect(port, host, () => finish(true))
    })
}