/** Проект в новом окне: в приложении — отдельное окно (electron/main.cjs), в браузере — новая вкладка. */
export function openProjectWindow(projectId: string): void {
    window.open(`/projects/${encodeURIComponent(projectId)}`, '_blank', 'noopener')
}

/** «Демо ИТП» → «ДИ», «Котельная» → «КО»: значок проекта на рельсе. */
export function projectInitials(name: string): string {
    const words = name.trim().split(/[\s\-_.]+/).filter(Boolean)
    const letters = words.length >= 2 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)
    return letters.toUpperCase()
}

/** Состояние обновления программы — electron/updater.cjs. */
export type AppUpdateState =
    | { status: 'unsupported' | 'idle' | 'checking' }
    | { status: 'latest'; checkedAt: number }
    | { status: 'downloading'; version: string; percent: number; unpacking?: boolean }
    | { status: 'ready'; version: string; failed?: string }
    | { status: 'updated'; version: string }
    | { status: 'error'; code: 'check' | 'folder' | 'download'; detail: string; version?: string }

/** Мост программы для Windows (electron/preload.cjs). */
export interface DesktopBridge {
    getUpdate(): Promise<AppUpdateState | null>
    checkUpdate(): Promise<AppUpdateState | null>
    restartToUpdate(): Promise<boolean>
    onUpdate(callback: (state: AppUpdateState) => void): () => void
    onUpdateNotice(callback: (state: AppUpdateState) => void): () => void
}

/** В браузере (в том числе вход по сети) моста нет. */
export function getDesktopBridge(): DesktopBridge | undefined {
    return typeof window === 'undefined' ? undefined : (window as Window & { fieldforgeDesktop?: DesktopBridge }).fieldforgeDesktop
}

/** Выпуск на GitHub: что нового и ручная загрузка. */
export function releasePage(version?: string): string {
    return `https://github.com/forestRaccoon/FieldForge/releases${version ? `/tag/v${version}` : ''}`
}
