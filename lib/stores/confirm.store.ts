import { create } from 'zustand'

export type ConfirmResult = 'confirm' | 'secondary' | 'cancel'

export interface ConfirmOptions {
    title: string
    description?: string
    confirmText?: string
    cancelText?: string
    /** Третья кнопка (например, «Не сохранять»). */
    secondaryText?: string
    /** Красная кнопка подтверждения. */
    destructive?: boolean
}

interface ConfirmRequest extends ConfirmOptions {
    resolve: (result: ConfirmResult) => void
}

interface ConfirmState {
    request: ConfirmRequest | null
}

export const useConfirmStore = create<ConfirmState>(() => ({ request: null }))

/** Диалог с выбором. Отрисовывает его ConfirmHost в корне приложения. */
export function ask(options: ConfirmOptions): Promise<ConfirmResult> {
    return new Promise((resolve) => {
        useConfirmStore.getState().request?.resolve('cancel')
        useConfirmStore.setState({ request: { ...options, resolve } })
    })
}

/** Да/нет. Замена window.confirm. */
export async function confirmAction(options: ConfirmOptions): Promise<boolean> {
    return (await ask(options)) === 'confirm'
}