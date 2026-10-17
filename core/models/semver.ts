/** Сравнение версий MAJOR.MINOR.PATCH: < 0, если a старше b не является. */
export function compareSemver(a: string, b: string): number {
    const pa = a.split('.').map(Number)
    const pb = b.split('.').map(Number)
    for (let i = 0; i < 3; i++) {
        const d = (pa[i] ?? 0) - (pb[i] ?? 0)
        if (d !== 0) return d
    }
    return 0
}

/** Версия в диапазоне [from, to]; незаданная граница не ограничивает. */
export function versionInRange(version: string, from: string | null, to: string | null): boolean {
    return (!from || compareSemver(version, from) >= 0) && (!to || compareSemver(version, to) <= 0)
}
