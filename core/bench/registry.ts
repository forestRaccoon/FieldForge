import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { AppError, BenchFileSchema, BenchSessionSchema, type BacnetIpAddress, type BenchSession, type BenchSnapshot, type ParameterValue } from '@core/models'
import { getDataDir } from '@core/config/paths'
import { onShutdown } from '@core/runtime/shutdown'
import { writeFileAtomic } from '@core/utils/files'
import { Listeners } from '@core/utils/listeners'
import { createLogger } from '@core/utils/logger'
import { BenchBacnetClient } from './BenchBacnetClient'
import { BenchBacnetServer } from './BenchBacnetServer'
import { BenchClient, type BenchWrite } from './BenchClient'
import { BenchServer } from './BenchServer'

type Runtime = BenchClient | BenchServer | BenchBacnetClient | BenchBacnetServer

const log = createLogger('bench')
const MAX_SESSIONS = 32

const benchFile = () => path.join(getDataDir(), 'bench.json')

/** Подключения стенда на весь сервер: настройки в data/bench.json, связь — пока включена. */
class BenchRegistry {
    /** Порядок вставки — порядок вкладок. */
    private readonly runtimes = new Map<string, Runtime>()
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

    private createRuntime(session: BenchSession): Runtime {
        const changed = () => this.listeners.emit()
        switch (session.role) {
            case 'client':
                return new BenchClient(session, changed)
            case 'server':
                return new BenchServer(session, changed)
            case 'bacnet-client':
                return new BenchBacnetClient(session, changed)
            case 'bacnet-server':
                return new BenchBacnetServer(session, changed)
        }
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

    private async require(id: string): Promise<Runtime> {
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
        else if (runtime instanceof BenchBacnetClient && session.role === 'bacnet-client') await runtime.apply(session)
        else if (runtime instanceof BenchBacnetServer && session.role === 'bacnet-server') await runtime.apply(session)
        else throw new AppError('bad-request', 'Вид подключения не меняется — создайте новое подключение')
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
        const runtime = await this.require(id)
        if (runtime instanceof BenchBacnetClient || runtime instanceof BenchBacnetServer) throw new AppError('bad-request', 'У подключения BACnet/IP нет регистров Modbus')
        await runtime.write(w)
    }

    private async bacnet(id: string): Promise<BenchBacnetClient> {
        const runtime = await this.require(id)
        if (!(runtime instanceof BenchBacnetClient)) throw new AppError('bad-request', 'Это не подключение BACnet/IP')
        return runtime
    }

    async discover(id: string, signal?: AbortSignal): Promise<number> {
        return (await this.bacnet(id)).discover(signal)
    }

    async browse(id: string, device: BacnetIpAddress, signal?: AbortSignal) {
        return (await this.bacnet(id)).browse(device, signal)
    }

    async writePoint(id: string, pointId: string, value: number | null): Promise<void> {
        await (await this.bacnet(id)).writePoint(pointId, value)
    }

    /** Значение объекта имитатора на сервере BACnet. */
    async setObject(id: string, deviceId: string, objectType: number, instance: number, value: number): Promise<void> {
        const runtime = await this.require(id)
        if (!(runtime instanceof BenchBacnetServer)) throw new AppError('bad-request', 'Это не сервер BACnet/IP')
        await runtime.setObject(deviceId, objectType, instance, value)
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
