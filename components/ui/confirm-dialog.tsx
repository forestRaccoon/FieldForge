'use client'

import { useRef } from 'react'
import { useConfirmStore, type ConfirmResult, type ConfirmOptions } from '@lib/stores/confirm.store'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@components/ui/dialog'

/**
 * Единственный диалог подтверждения в приложении.
 * Вызывается функциями ask() и confirmAction() из любого места, отрисовывается здесь.
 */
export function ConfirmHost() {
    const { t } = useTranslation()
    const request = useConfirmStore((s) => s.request)

    // Текст остаётся на экране, пока диалог закрывается с анимацией
    const last = useRef<ConfirmOptions | null>(null)
    if (request) last.current = request
    const shown = request ?? last.current

    function finish(result: ConfirmResult) {
        const current = useConfirmStore.getState().request
        if (!current) return
        useConfirmStore.setState({ request: null })
        current.resolve(result)
    }

    return (
        <Dialog open={request !== null} onOpenChange={(open) => !open && finish('cancel')}>
            {/* Три кнопки с длинными подписями не помещаются в узкий диалог */}
            <DialogContent className={shown?.secondaryText ? 'sm:max-w-lg' : 'sm:max-w-md'}>
                <DialogHeader>
                    <DialogTitle>{shown?.title ?? t('confirm.title')}</DialogTitle>
                    {shown?.description && (
                        <DialogDescription className="whitespace-pre-line">{shown.description}</DialogDescription>
                    )}
                </DialogHeader>

                <DialogFooter className="gap-2 sm:flex-wrap sm:space-x-0">
                    <Button variant="outline" onClick={() => finish('cancel')}>
                        {shown?.cancelText ?? t('common.cancel')}
                    </Button>
                    {shown?.secondaryText && (
                        <Button variant="secondary" onClick={() => finish('secondary')}>
                            {shown.secondaryText}
                        </Button>
                    )}
                    <Button
                        variant={shown?.destructive ? 'destructive' : 'default'}
                        onClick={() => finish('confirm')}
                        autoFocus
                    >
                        {shown?.confirmText ?? t('common.confirm')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}