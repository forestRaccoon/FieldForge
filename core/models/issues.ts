import type { ZodError } from 'zod'

export interface SchemaIssue {
    /** Путь в документе. Для параметров вместо индекса подставляется key: configuration.parameters[P0.08].min */
    path: string
    message: string
}

const SECTIONS = new Set(['configuration', 'monitoring', 'communication'])

export function formatZodIssues(error: ZodError, input?: unknown): SchemaIssue[] {
    return error.issues.map((issue) => ({
        path: describePath(issue.path, input),
        message: issue.message,
    }))
}

function describePath(path: (string | number)[], input: unknown): string {
    const parts: string[] = []
    path.forEach((segment, i) => {
        if (typeof segment === 'number') {
            const key =
                i === 2 && SECTIONS.has(String(path[0])) && path[1] === 'parameters'
                    ? lookupParameterKey(input, String(path[0]), segment)
                    : null
            const suffix = `[${key ?? segment}]`
            if (parts.length === 0) parts.push(suffix)
            else parts[parts.length - 1] += suffix
        } else {
            parts.push(segment)
        }
    })
    return parts.join('.')
}

function lookupParameterKey(input: unknown, section: string, index: number): string | null {
    if (!isRecord(input)) return null
    const sec = input[section]
    if (!isRecord(sec) || !Array.isArray(sec.parameters)) return null
    const param: unknown = sec.parameters[index]
    return isRecord(param) && typeof param.key === 'string' ? param.key : null
}

/** Читает строковое поле верхнего уровня, не валидируя остальное (schemaVersion, formatVersion). */
export function readStringField(input: unknown, field: string): string | null {
    if (!isRecord(input)) return null
    const value = input[field]
    return typeof value === 'string' ? value : null
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v)
}