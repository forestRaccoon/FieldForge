// =============================================================================
// SVG-ОБОЗНАЧЕНИЯ УЗЛОВ СХЕМЫ (минималистичные, не фото)
// =============================================================================

interface IconProps {
    className?: string
}

/** ПК: монитор с подставкой и системный блок. */
export function PcIcon({ className }: IconProps) {
    return (
        <svg viewBox="0 0 64 48" fill="none" className={className} aria-hidden>
            <rect x="2" y="4" width="40" height="28" rx="3" stroke="currentColor" strokeWidth="2" />
            <rect x="7" y="9" width="30" height="18" rx="1" fill="currentColor" opacity="0.18" />
            <path d="M17 38h10M22 32v6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            <rect x="48" y="4" width="14" height="38" rx="2" stroke="currentColor" strokeWidth="2" />
            <path d="M52 11h6M52 16h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.7" />
            <circle cx="55" cy="34" r="2" fill="currentColor" />
        </svg>
    )
}

/** Преобразователь частоты: корпус, дисплей, кнопки панели, решётка радиатора, клеммы. */
export function VfdIcon({ className }: IconProps) {
    return (
        <svg viewBox="0 0 40 56" fill="none" className={className} aria-hidden>
            <rect x="2" y="2" width="36" height="52" rx="3" stroke="currentColor" strokeWidth="2" />
            <rect x="8" y="8" width="24" height="10" rx="1.5" fill="currentColor" opacity="0.2" />
            <path d="M11 13h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="12" cy="25" r="2" fill="currentColor" opacity="0.75" />
            <circle cx="20" cy="25" r="2" fill="currentColor" opacity="0.75" />
            <circle cx="28" cy="25" r="2" fill="currentColor" opacity="0.75" />
            <path d="M9 33h22M9 37h22M9 41h22" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.45" />
            <path d="M10 49v-3M16 49v-3M24 49v-3M30 49v-3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
    )
}

/** Задвижка с электроприводом: корпус привода с мотором и маховиком, шток, клиновая задвижка с фланцами. */
export function ValveIcon({ className }: IconProps) {
    return (
        <svg viewBox="0 0 40 56" fill="none" className={className} aria-hidden>
            <rect x="8" y="3" width="24" height="16" rx="2" stroke="currentColor" strokeWidth="2" />
            <rect x="32" y="7" width="6" height="8" rx="1" stroke="currentColor" strokeWidth="1.6" />
            <path d="M12 8h8M12 12h5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.6" />
            <circle cx="26" cy="11" r="3" stroke="currentColor" strokeWidth="1.4" opacity="0.8" />
            <path d="M20 19v10M15 29h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            <path d="M5 34l15 8-15 8z M35 34l-15 8 15 8z" fill="currentColor" opacity="0.2" />
            <path d="M5 34l15 8-15 8z M35 34l-15 8 15 8z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
            <path d="M2 33v18M38 33v18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
    )
}

/** Неизвестное устройство: модуль на DIN-рейку со знаком вопроса — без привязки к виду оборудования. */
export function UnknownIcon({ className }: IconProps) {
    return (
        <svg viewBox="0 0 40 56" fill="none" className={className} aria-hidden>
            <rect x="4" y="4" width="32" height="48" rx="3" stroke="currentColor" strokeWidth="2" strokeDasharray="4 3" />
            <path
                d="M15 22a5 5 0 1 1 7.5 4.3c-1.6.9-2.5 2-2.5 3.7v1.5"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
            />
            <circle cx="20" cy="37" r="1.6" fill="currentColor" />
            <path d="M10 46h4M18 46h4M26 46h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.6" />
        </svg>
    )
}

/** Обозначение узла по виду оборудования; без профиля — неизвестное устройство. */
export const CATEGORY_ICONS = { vfd: VfdIcon, valve: ValveIcon } as const
