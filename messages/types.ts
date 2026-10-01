/** Ключи форм множественного числа, которых нет в английском языке. */
type PluralExtra<K> = Extract<K, `${string}_few` | `${string}_many`>

/**
 * Тип словаря другого языка по русскому образцу: все ключи обязательны,
 * кроме форм _few и _many (в английском только _one и _other).
 */
export type Translations<T> = Omit<Record<Extract<keyof T, string>, string>, PluralExtra<keyof T>> &
    Partial<Record<PluralExtra<keyof T>, string>>