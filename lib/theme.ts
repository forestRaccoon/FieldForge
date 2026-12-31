/** Тема хранится в cookie, как и язык: сервер сразу рисует нужную, без мигания. */
export const THEMES = ['dark', 'light', 'system'] as const
export type Theme = (typeof THEMES)[number]

export const THEME_COOKIE = 'ff-theme'
/** Тёмная — как было до появления светлой: у тех, кто уже работает, ничего не меняется сам собой. */
export const DEFAULT_THEME: Theme = 'dark'

export function parseTheme(value: string | null | undefined): Theme {
    return (THEMES as readonly string[]).includes(value ?? '') ? (value as Theme) : DEFAULT_THEME
}

/**
 * «Как в системе»: сервер не знает настройку Windows, поэтому класс ставит скрипт до первой отрисовки.
 * Строка подставляется в <head> как есть — без внешних данных.
 */
export const SYSTEM_THEME_SCRIPT =
    "try{if(matchMedia('(prefers-color-scheme: dark)').matches)document.documentElement.classList.add('dark')}catch(e){}"
