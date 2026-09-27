import type { Project } from '@core/models'
import type { ISessionManager } from './ISessionManager'
import { RtuSessionManager } from './RtuSessionManager'
import { TcpSessionManager } from './TcpSessionManager'

/**
 * Создаёт менеджер сессии под тип окружения проекта.
 */
export function createSessionManager(project: Project): ISessionManager {
    if (project.environment.type === 'rtu') {
        return new RtuSessionManager()
    }
    return new TcpSessionManager()
}