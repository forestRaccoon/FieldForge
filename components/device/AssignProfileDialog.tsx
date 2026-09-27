'use client'

import { useEffect, useMemo, useState } from 'react'
import { Search, Check } from 'lucide-react'
import { toast } from 'sonner'
import { api, ApiClientError } from '@lib/api'
import { useProjectStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@components/ui/dialog'
import { cn } from '@lib/utils'

// =============================================================================
// ТИПЫ
// =============================================================================

interface CatalogVersion {
    key: string
    version: string
    protocols: string[]
}

interface CatalogEntry {
    code: string
    vendor: string
    model: string
    type: { en: string; ru: string }
    versions: CatalogVersion[]
}

interface AssignProfileDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    deviceId: string
}

// =============================================================================
// КОМПОНЕНТ
// =============================================================================

export function AssignProfileDialog({
                                        open,
                                        onOpenChange,
                                        deviceId,
                                    }: AssignProfileDialogProps) {
    const { t, locale } = useTranslation()
    const updateDevice = useProjectStore((s) => s.updateDevice)
    const profiles = useProjectStore((s) => s.profiles)

    const [entries, setEntries] = useState<CatalogEntry[]>([])
    const [loading, setLoading] = useState(false)
    const [search, setSearch] = useState('')
    const [selectedKey, setSelectedKey] = useState<string | null>(null)

    // ===========================================================================
    // ЗАГРУЗКА КАТАЛОГА
    // ===========================================================================

    useEffect(() => {
        if (!open) return

        setSearch('')
        setSelectedKey(null)

        void (async () => {
            setLoading(true)
            try {
                const data = await api.get<CatalogEntry[]>('/api/profiles')
                setEntries(data)
            } catch (e) {
                const message =
                    e instanceof ApiClientError ? e.message : 'Не удалось загрузить каталог'
                toast.error(message)
            } finally {
                setLoading(false)
            }
        })()
    }, [open])

    // ===========================================================================
    // ФИЛЬТРАЦИЯ
    // ===========================================================================

    const filtered = useMemo(() => {
        if (!search.trim()) return entries
        const query = search.toLowerCase()
        return entries.filter(
            (entry) =>
                entry.code.toLowerCase().includes(query) ||
                entry.vendor.toLowerCase().includes(query) ||
                entry.model.toLowerCase().includes(query)
        )
    }, [entries, search])

    // ===========================================================================
    // ПРИМЕНЕНИЕ
    // ===========================================================================

    function handleAssign() {
        if (!selectedKey) return

        // Находим профиль в уже загруженных
        const profile = profiles[selectedKey]
        if (!profile) {
            toast.error('Профиль не загружен')
            return
        }

        // Обновляем устройство в проекте
        updateDevice(deviceId, {
            status: 'identified',
            profileRef: selectedKey,
            byteOrder: profile.defaults.byteOrder,
        } as never)

        toast.success(`Профиль назначен: ${profile.vendor} ${profile.model}`)
        onOpenChange(false)
    }

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>{t('device.assignProfile')}</DialogTitle>
                </DialogHeader>

                {/* Поиск */}
                <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Поиск по вендору, модели или коду"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="pl-9"
                        autoFocus
                    />
                </div>

                {/* Список */}
                <div className="max-h-96 overflow-auto border rounded-md">
                    {loading ? (
                        <div className="p-8 text-center text-muted-foreground text-sm">
                            {t('app.loading')}
                        </div>
                    ) : filtered.length === 0 ? (
                        <div className="p-8 text-center text-muted-foreground text-sm">
                            {entries.length === 0
                                ? 'Каталог пуст. Импортируйте профили через раздел «Каталог».'
                                : 'Ничего не найдено'}
                        </div>
                    ) : (
                        filtered.map((entry) => (
                            <div key={entry.code} className="border-b last:border-b-0">
                                {/* Заголовок модели */}
                                <div className="px-3 py-2 bg-muted/30">
                                    <div className="text-sm font-medium">
                                        {entry.vendor} — {entry.model}
                                    </div>
                                    <div className="text-xs text-muted-foreground">
                                        {entry.type[locale]} · {entry.code}
                                    </div>
                                </div>

                                {/* Версии */}
                                {entry.versions.map((v) => {
                                    const isSelected = selectedKey === v.key
                                    return (
                                        <button
                                            key={v.key}
                                            type="button"
                                            onClick={() => setSelectedKey(v.key)}
                                            className={cn(
                                                'w-full flex items-center justify-between px-3 py-2 text-sm text-left transition-colors',
                                                isSelected
                                                    ? 'bg-accent text-accent-foreground'
                                                    : 'hover:bg-accent/50'
                                            )}
                                        >
                                            <div className="flex items-center gap-2">
                                                <div
                                                    className={cn(
                                                        'h-4 w-4 rounded-full border flex items-center justify-center',
                                                        isSelected
                                                            ? 'border-primary bg-primary'
                                                            : 'border-muted-foreground'
                                                    )}
                                                >
                                                    {isSelected && (
                                                        <Check className="h-3 w-3 text-primary-foreground" />
                                                    )}
                                                </div>
                                                <span className="font-mono">v{v.version}</span>
                                            </div>
                                            <span className="text-xs text-muted-foreground">
                        {v.protocols.join(', ')}
                      </span>
                                        </button>
                                    )
                                })}
                            </div>
                        ))
                    )}
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        {t('common.cancel')}
                    </Button>
                    <Button onClick={handleAssign} disabled={!selectedKey}>
                        Назначить
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}