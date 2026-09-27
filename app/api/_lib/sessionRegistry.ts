import type { Project, Profile } from '@core/models'
import { createSessionManager, type ISessionManager } from '@core/session'
import { createLogger } from '@core/utils/logger'

const log = createLogger('SessionRegistry')

// =============================================================================
// ТИПЫ
// =============================================================================

interface ActiveSession {
    projectFileName: string
    manager: ISessionManager
    openedAt: number
}

class SessionRegistryImpl {
    private sessions: Map<string, ActiveSession> = new Map()

    /**
     * Открывает сессию для проекта. Если сессия с таким именем уже открыта —
     * закрывает её и открывает новую.
     */
    async open(
        projectFileName: string,
        project: Project,
        profiles: Record<string, Profile>
    ): Promise<ISessionManager> {
        await this.close(projectFileName)

        const manager = createSessionManager(project)
        await manager.open({ projectFileName, project, profiles })

        this.sessions.set(projectFileName, {
            projectFileName,
            manager,
            openedAt: Date.now(),
        })

        log.info(`Сессия открыта: ${projectFileName}`)
        return manager
    }

    /**
     * Возвращает активную сессию или null.
     */
    get(projectFileName: string): ISessionManager | null {
        return this.sessions.get(projectFileName)?.manager ?? null
    }

    /**
     * Возвращает активную сессию или бросает ошибку.
     * Используется в эндпоинтах, где сессия обязательна.
     */
    require(projectFileName: string): ISessionManager {
        const session = this.get(projectFileName)
        if (!session) {
            throw new Error(`Проект не открыт: ${projectFileName}`)
        }
        return session
    }

    /**
     * Закрывает сессию проекта.
     */
    async close(projectFileName: string): Promise<void> {
        const session = this.sessions.get(projectFileName)
        if (!session) return

        try {
            await session.manager.close()
        } catch (e) {
            log.warn(`Ошибка закрытия сессии ${projectFileName}: ${(e as Error).message}`)
        }

        this.sessions.delete(projectFileName)
        log.info(`Сессия закрыта: ${projectFileName}`)
    }

    /**
     * Закрывает все сессии. Используется при завершении процесса.
     */
    async closeAll(): Promise<void> {
        const names = Array.from(this.sessions.keys())
        for (const name of names) {
            await this.close(name)
        }
    }

    /**
     * Список активных сессий.
     */
    list(): string[] {
        return Array.from(this.sessions.keys())
    }
}

// =============================================================================
// СИНГЛТОН
// =============================================================================

const globalForRegistry = globalThis as unknown as {
    __sessionRegistry?: SessionRegistryImpl
}

export const sessionRegistry: SessionRegistryImpl =
    globalForRegistry.__sessionRegistry ?? new SessionRegistryImpl()

if (process.env.NODE_ENV !== 'production') {
    globalForRegistry.__sessionRegistry = sessionRegistry
}