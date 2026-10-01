import type { Localized } from './common.schema'
import type { Protocol } from './protocol'

// =============================================================================
// КАТАЛОГ ДЛЯ UI (общие типы сервера и браузера)
// =============================================================================

export interface VendorSummary {
    code: string
    name: string
    description?: Localized
    website?: string
    /** Ссылка с ?v=<время изменения>; null — логотипа нет. */
    iconUrl: string | null
    modelsCount: number
    versionsCount: number
    /** Сумма предупреждений проверки по всем версиям. */
    warningCount: number
    /** _vendor.json повреждён — текст ошибки. */
    metaProblem: string | null
}

export interface ModelVersionInfo {
    key: string
    version: string
    protocols: Protocol[]
    warningCount: number
}

export interface VendorModelInfo {
    code: string
    vendor: string
    model: string
    type: Localized
    imageUrl: string | null
    /** От новой к старой. */
    versions: ModelVersionInfo[]
}

export interface VendorDetails {
    vendor: VendorSummary
    models: VendorModelInfo[]
}