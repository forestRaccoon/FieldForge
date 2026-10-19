import { abortedError } from './errors'

/** Меньше — важнее. */
export const PRIORITY = {
    user: 0, // чтение и запись по действию пользователя
    status: 1, // фоновый опрос статуса
    watch: 2, // авто-обновление вкладки
    scan: 3, // сканирование
    background: 4, // фоновая сверка конфигурации с проектом
} as const
export type Priority = keyof typeof PRIORITY

interface Job {
    priority: number
    execute: () => Promise<void>
    cancel: (error: Error) => void
    signal?: AbortSignal
    onAbort?: () => void
}

/**
 * Очередь запросов одного канала: выполняется строго одна задача за раз,
 * следующей берётся самая приоритетная (при равенстве — по порядку постановки).
 * Начатая задача не прерывается.
 */
export class RequestQueue {
    private readonly jobs: Job[] = []
    private running = false

    enqueue<T>(priority: Priority, run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
        if (signal?.aborted) return Promise.reject(abortedError())

        return new Promise<T>((resolve, reject) => {
            const job: Job = {
                priority: PRIORITY[priority],
                execute: async () => {
                    try {
                        resolve(await run())
                    } catch (e) {
                        reject(e)
                    }
                },
                cancel: (error) => reject(error),
                signal,
            }

            if (signal) {
                job.onAbort = () => {
                    if (this.remove(job)) job.cancel(abortedError())
                }
                signal.addEventListener('abort', job.onAbort, { once: true })
            }

            const index = this.jobs.findIndex((j) => j.priority > job.priority)
            if (index < 0) this.jobs.push(job)
            else this.jobs.splice(index, 0, job)

            void this.pump()
        })
    }

    /** Отклоняет все ожидающие задачи (отключение связи). Выполняющаяся завершится сама. */
    rejectAll(error: Error): void {
        for (const job of this.jobs.splice(0)) {
            this.detach(job)
            job.cancel(error)
        }
    }

    get size(): number {
        return this.jobs.length
    }

    private remove(job: Job): boolean {
        const i = this.jobs.indexOf(job)
        if (i < 0) return false
        this.jobs.splice(i, 1)
        return true
    }

    private detach(job: Job): void {
        if (job.signal && job.onAbort) job.signal.removeEventListener('abort', job.onAbort)
    }

    private async pump(): Promise<void> {
        if (this.running) return
        this.running = true
        try {
            for (let job = this.jobs.shift(); job; job = this.jobs.shift()) {
                this.detach(job)
                await job.execute()
            }
        } finally {
            this.running = false
        }
    }
}