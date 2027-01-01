import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { AppError, BenchFileSchema, BenchSessionSchema, type BenchSession, type BenchSnapshot, type ParameterValue } from '@core/models'
import { getDataDir } from '@core/config/paths'
import { onShutdown } from '@core/runtime/shutdown'
import { writeFileAtomic } from '@core/utils/files'
import { Listeners } from '@core/utils/listeners'
import { createLogger } from '@core/utils/logger'
import { BenchClient, type BenchWrite } from './BenchClient'
import { BenchServer } from './BenchServer'

const log = createLogger('bench')
const MAX_SESSIONS = 32

const benchFile = () => path.join(getDataDir(), 'bench.json')

/** Подключения стенда на весь сервер: настройки в data/bench.json, связь — пока включена. */
class BenchRegistry {
    /** Порядок вставки — порядок вкладок. */
    private readonly runtimes = new Map<string, BenchClient | BenchServer>()
    private readonly listeners = new Listeners<void>()
    private loading: Promise<void> | null = null
    private saving: Promise<void> = Promise.resolve()

    ensureLoaded(): Promise<void> {
        this.loading ??= this.load()
        return this.loading
    }

    private async load(): Promise<void> {
        let raw: string
        try {
            raw = await fs.readFile(benchFile(), 'utf-8')
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== 'ENOENT') log.warn(`bench.json не прочитан: ${(e as Error).message}`)
            return
        }
        try {
            for (const s of BenchFileSchema.parse(JSON.parse(raw)).sessions) this.runtimes.set(s.id, this.createRuntime(s))
        } catch (e) {
            // Следующее сохранение перепишет файл — прежний остаётся копией
            await fs.copyFile(benchFile(), `${benchFile()}.bad`).catch(() => undefined)
            log.warn(`bench.json повреждён (копия — bench.json.bad), подключения стенда не загружены: ${(e as Error).message}`)
        }
    }

    private createRuntime(session: BenchSession): BenchClient | BenchServer {
        const changed = () => this.listeners.emit()
        return session.role === 'client' ? new BenchClient(session, changed) : new BenchServer(session, changed)
    }

    /** Записи по очереди: последняя всегда с актуальным списком. */
    private persist(): Promise<void> {
        this.saving = this.saving
            .then(() => writeFileAtomic(benchFile(), JSON.stringify({ sessions: this.sessions() }, null, 2)))
            .catch((e: unknown) => log.warn(`bench.json не сохранён: ${(e as Error).message}`))
        return this.saving
    }

    private sessions(): BenchSession[] {
        return Array.from(this.runtimes.values(), (c) => c.config)
    }

    private async require(id: string): Promise<BenchClient | BenchServer> {
        await this.ensureLoaded()
        const runtime = this.runtimes.get(id)
        if (!runtime) throw new AppError('not-found', 'Подключение стенда не найдено', { id })
        return runtime
    }

    async create(input: Record<string, unknown>): Promise<BenchSession> {
        await this.ensureLoaded()
        if (this.runtimes.size >= MAX_SESSIONS) throw new AppError('bad-request', `Не больше ${MAX_SESSIONS} подключений`)
        const session = BenchSessionSchema.parse({ ...input, id: randomUUID() })
        this.runtimes.set(session.id, this.createRuntime(session))
        await this.persist()
        this.listeners.emit()
        return session
    }

    async update(id: string, input: Record<string, unknown>): Promise<BenchSession> {
        const runtime = await this.require(id)
        const session = BenchSessionSchema.parse({ ...input, id })
        if (runtime instanceof BenchClient && session.role === 'client') await runtime.apply(session)
        else if (runtime instanceof BenchServer && session.role === 'server') await runtime.apply(session)
        else throw new AppError('bad-request', 'Клиент и сервер друг в друга не превращаются — создайте новое подключение')
        await this.persist()
        return session
    }

    async remove(id: string): Promise<void> {
        const runtime = await this.require(id)
        await runtime.disconnect()
        this.runtimes.delete(id)
        await this.persist()
        this.listeners.emit()
    }

    async connect(id: string, takeover: boolean): Promise<void> {
        await (await this.require(id)).connect(takeover)
    }

    async disconnect(id: string): Promise<void> {
        await (await this.require(id)).disconnect()
    }

    async write(id: string, w: BenchWrite): Promise<void> {
        await (await this.require(id)).write(w)
    }

    async reset(id: string): Promise<void> {
        ;(await this.require(id)).reset()
    }

    /** Параметр имитатора на сервере: значение в единицах профиля. */
    async setParameter(id: string, deviceId: string, key: string, value: ParameterValue): Promise<void> {
        const runtime = await this.require(id)
        if (!(runtime instanceof BenchServer)) throw new AppError('bad-request', 'Имитаторы есть только у сервера')
        await runtime.setParameter(deviceId, key, value)
    }

    /** Настройки, состояние и строки журнала новее курсоров окна (курсоры сдвигаются). */
    snapshot(cursors: Map<string, number>): BenchSnapshot {
        const out: BenchSnapshot = { sessions: this.sessions(), states: {}, traffic: {} }
        for (const [id, runtime] of this.runtimes) {
            out.states[id] = runtime.state()
            const lines = runtime.trafficSince(cursors.get(id) ?? 0)
            if (lines.length > 0) {
                out.traffic[id] = lines
                cursors.set(id, lines[lines.length - 1].id)
            }
        }
        return out
    }

    onChange(listener: () => void): () => void {
        return this.listeners.add(listener)
    }

    /** Остановка сервера: COM-порты отпускаются. */
    async closeAll(): Promise<void> {
        await Promise.all(Array.from(this.runtimes.values(), (c) => c.disconnect()))
    }
}

const KEY = Symbol.for('field-forge.bench')
const g = globalThis as unknown as { [KEY]?: BenchRegistry }

export const benchRegistry: BenchRegistry = g[KEY] ?? (g[KEY] = new BenchRegistry())

onShutdown('bench', () => benchRegistry.closeAll())
