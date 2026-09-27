// =============================================================================
// УРОВНИ
// =============================================================================

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]

const LEVEL_PRIORITY: Record<LogLevel, number> = {
    debug: 0,
    info: 1,
    warn: 2,
    error: 3,
}

/**
 * Минимальный уровень логирования.
 * В dev-режиме — debug, в prod — info.
 */
function getMinLevel(): LogLevel {
    if (process.env.NODE_ENV === 'development') return 'debug'
    return 'info'
}

// =============================================================================
// ФОРМАТИРОВАНИЕ
// =============================================================================

const COLORS = {
    debug: '\x1b[90m', // серый
    info: '\x1b[36m',  // циан
    warn: '\x1b[33m',  // жёлтый
    error: '\x1b[31m', // красный
    reset: '\x1b[0m',
} as const

function formatTimestamp(): string {
    return new Date().toISOString()
}

function formatPrefix(level: LogLevel, scope?: string): string {
    const timestamp = formatTimestamp()
    const levelUpper = level.toUpperCase().padEnd(5)
    const scopePart = scope ? ` [${scope}]` : ''

    // В dev-режиме — с цветами
    if (process.env.NODE_ENV === 'development') {
        const color = COLORS[level]
        return `${COLORS.reset}${timestamp} ${color}${levelUpper}${COLORS.reset}${scopePart}`
    }

    // В prod — без цветов
    return `${timestamp} ${levelUpper}${scopePart}`
}

// =============================================================================
// ЛОГГЕР
// =============================================================================

export interface Logger {
    debug(message: string, ...args: unknown[]): void
    info(message: string, ...args: unknown[]): void
    warn(message: string, ...args: unknown[]): void
    error(message: string, ...args: unknown[]): void
}

/**
 * Создаёт логгер с указанным scope (например, "ProfileLoader").
 * Scope выводится в каждой строке, чтобы в общем потоке логов было видно,
 * откуда пришло сообщение.
 */
export function createLogger(scope: string): Logger {
    const minLevel = getMinLevel()
    const minPriority = LEVEL_PRIORITY[minLevel]

    function log(level: LogLevel, message: string, args: unknown[]): void {
        if (LEVEL_PRIORITY[level] < minPriority) return

        const prefix = formatPrefix(level, scope)
        const target =
            level === 'error' ? console.error :
                level === 'warn' ? console.warn :
                    console.log

        if (args.length > 0) {
            target(prefix, message, ...args)
        } else {
            target(prefix, message)
        }
    }

    return {
        debug: (message, ...args) => log('debug', message, args),
        info: (message, ...args) => log('info', message, args),
        warn: (message, ...args) => log('warn', message, args),
        error: (message, ...args) => log('error', message, args),
    }
}