import fs from 'node:fs/promises'

/** Время изменения файла для ссылок ?v=…; '0' — файла нет. */
export async function fileVersion(filePath: string): Promise<string> {
    try {
        return String(Math.floor((await fs.stat(filePath)).mtimeMs))
    } catch {
        return '0'
    }
}

/**
 * Изображение каталога. SVG может содержать скрипты — запрещаем их (CSP + sandbox).
 * Ссылки с ?v= кэшируются надолго: после замены файла меняется сама ссылка.
 */
export function imageResponse(data: Buffer, mime: string, versioned: boolean): Response {
    return new Response(new Uint8Array(data), {
        headers: {
            'Content-Type': mime,
            'Cache-Control': versioned ? 'public, max-age=31536000, immutable' : 'no-cache',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
        },
    })
}