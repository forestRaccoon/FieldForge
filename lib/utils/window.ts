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
