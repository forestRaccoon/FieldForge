// Остановка сервера: всё, что держит COM-порты, закрывается до выхода (иначе на Windows порты остаются занятыми).
// Проекты и стенд связи регистрируются сами — какой модуль загрузился, тот и закроется.

const KEY = Symbol.for('field-forge.shutdown')
const g = globalThis as unknown as { [KEY]?: Map<string, () => Promise<void>> }

/** Сигналы перехватываются один раз на процесс; name — повторная загрузка модуля заменяет, а не добавляет. */
export function onShutdown(name: string, close: () => Promise<void>): void {
    if (!g[KEY]) {
        const closers = new Map<string, () => Promise<void>>()
        g[KEY] = closers
        const shutdown = () => {
            const timer = setTimeout(() => process.exit(0), 3000)
            void Promise.allSettled(Array.from(closers.values(), (fn) => fn())).finally(() => {
                clearTimeout(timer)
                process.exit(0)
            })
        }
        process.once('SIGINT', shutdown)
        process.once('SIGTERM', shutdown)
    }
    g[KEY].set(name, close)
}
