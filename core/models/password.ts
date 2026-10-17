// =============================================================================
// ПАРОЛЬ ДОСТУПА ИЗ СЕТИ — общие правила для сервера и формы
// =============================================================================

export const PASSWORD_MIN_LENGTH = 6
export const PASSWORD_MAX_LENGTH = 18

export type PasswordProblem = 'empty' | 'short' | 'length' | 'chars' | 'digit' | 'symbol'

/** 6–18 символов: латинские буквы, цифры и знаки ASCII (без пробела); хотя бы одна цифра и один знак. */
export function passwordProblem(password: string): PasswordProblem | null {
    if (!password) return 'empty'
    if (password.length < PASSWORD_MIN_LENGTH) return 'short'
    if (password.length > PASSWORD_MAX_LENGTH) return 'length'
    if (!/^[\x21-\x7e]+$/.test(password)) return 'chars'
    if (!/[0-9]/.test(password)) return 'digit'
    if (!/[^A-Za-z0-9]/.test(password)) return 'symbol'
    return null
}
