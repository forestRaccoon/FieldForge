'use client'

import { useEffect, useState } from 'react'
import { RefreshCw, Upload, Download, Trash2, ChevronRight, AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { api, ApiClientError, encodeProfileKey } from '@lib/api'
import { useTranslation, type TranslationKey } from '@/messages'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { AppShell } from '@components/layout/AppShell'
import { ImportProfileDialog } from '@components/catalog/ImportProfileDialog'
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

interface CatalogError {
    filePath: string
    message: string
    details?: Array<{ path: string; message: string }>
}

interface CatalogResponse {
    entries: CatalogEntry[]
    errors: CatalogError[]
}

// =============================================================================
// СТРАНИЦА
// =============================================================================

export default function CatalogPage() {
    const { t, locale } = useTranslation()

    const [entries, setEntries] = useState<CatalogEntry[]>([])
    const [loadErrors, setLoadErrors] = useState<CatalogError[]>([])
    const [loading, setLoading] = useState(true)
    const [importOpen, setImportOpen] = useState(false)
    const [expandedCode, setExpandedCode] = useState<string | null>(null)

    // ===========================================================================
    // ЗАГРУЗКА
    // ===========================================================================

    async function loadCatalog() {
        setLoading(true)
        try {
            const data = await api.get<CatalogResponse>('/api/profiles')
            setEntries(data.entries)
            setLoadErrors(data.errors)
        } catch (e) {
            const message =
                e instanceof ApiClientError ? e.message : 'Не удалось загрузить каталог'
            toast.error(message)
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        void loadCatalog()
    }, [])

    // ===========================================================================
    // ДЕЙСТВИЯ
    // ===========================================================================

    async function handleDelete(key: string) {
        if (!confirm(t('catalog.delete.confirm', { key }))) return

        try {
            await api.delete(`/api/profiles/${encodeProfileKey(key)}`)
            toast.success(`Профиль ${key} удалён`)
            void loadCatalog()
        } catch (e) {
            const message = e instanceof ApiClientError ? e.message : 'Ошибка удаления'
            toast.error(message)
        }
    }

    async function handleExport(key: string) {
        try {
            const response = await fetch(`/api/profiles/${encodeProfileKey(key)}/export`)
            if (!response.ok) {
                throw new Error(`Сервер вернул ${response.status}`)
            }

            const blob = await response.blob()
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = `${key.replace(/[^a-z0-9.@-]/gi, '_')}.json`
            document.body.appendChild(a)
            a.click()
            document.body.removeChild(a)
            URL.revokeObjectURL(url)

            toast.success('Профиль экспортирован')
        } catch (e) {
            const message = e instanceof Error ? e.message : 'Ошибка экспорта'
            toast.error(message)
        }
    }

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    const isEmpty = entries.length === 0

    return (
        <AppShell>
            <div className="container mx-auto py-8">
                <div className="mb-6 flex items-center justify-between">
                    <h1 className="text-2xl font-semibold">{t('catalog.title')}</h1>

                    <div className="flex gap-2">
                        <Button
                            variant="outline"
                            size="icon"
                            onClick={() => void loadCatalog()}
                            disabled={loading}
                            title="Обновить"
                        >
                            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                        </Button>

                        <Button onClick={() => setImportOpen(true)}>
                            <Upload className="h-4 w-4" />
                            {t('catalog.import')}
                        </Button>
                    </div>
                </div>

                {/* Ошибки загрузки */}
                {loadErrors.length > 0 && (
                    <div className="mb-4 space-y-2">
                        {loadErrors.map((err, i) => (
                            <div
                                key={i}
                                className="flex items-start gap-3 p-3 bg-destructive/10 border border-destructive/30 rounded-md"
                            >
                                <AlertCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
                                <div className="text-sm min-w-0 flex-1">
                                    <div className="font-medium mb-1">
                                        Не удалось загрузить профиль
                                    </div>
                                    <div className="font-mono text-xs text-muted-foreground break-all mb-1">
                                        {err.filePath}
                                    </div>
                                    <div className="text-xs">{err.message}</div>
                                    {err.details && err.details.length > 0 && (
                                        <ul className="text-xs mt-2 space-y-0.5">
                                            {err.details.slice(0, 5).map((d, j) => (
                                                <li key={j} className="font-mono">
                                                    {d.path || '(root)'}: {d.message}
                                                </li>
                                            ))}
                                            {err.details.length > 5 && (
                                                <li className="text-muted-foreground">
                                                    ...и ещё {err.details.length - 5}
                                                </li>
                                            )}
                                        </ul>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {loading && isEmpty ? (
                    <div className="text-center py-16 text-muted-foreground">
                        {t('app.loading')}
                    </div>
                ) : isEmpty ? (
                    <Card>
                        <CardContent className="py-16 text-center">
                            <p className="text-muted-foreground mb-4">{t('catalog.empty')}</p>
                            {/* Кнопка «Импортировать» больше не дублируется —
                  она есть в шапке, оттуда и импортируйте */}
                        </CardContent>
                    </Card>
                ) : (
                    <div className="space-y-4">
                        {entries.map((entry) => {
                            const expanded = expandedCode === entry.code

                            return (
                                <Card key={entry.code}>
                                    <CardHeader className="pb-3">
                                        <button
                                            type="button"
                                            onClick={() => setExpandedCode(expanded ? null : entry.code)}
                                            className="w-full flex items-start gap-2 text-left"
                                        >
                                            <ChevronRight
                                                className={cn(
                                                    'h-4 w-4 mt-1 text-muted-foreground transition-transform shrink-0',
                                                    expanded && 'rotate-90'
                                                )}
                                            />
                                            <div className="flex-1 min-w-0">
                                                <CardTitle className="text-base">
                                                    {entry.vendor} — {entry.model}
                                                </CardTitle>
                                                <p className="text-sm text-muted-foreground">
                                                    {entry.type[locale]} · {entry.code} ·{' '}
                                                    {entry.versions.length}{' '}
                                                    {pluralizeVersions(entry.versions.length, t)}
                                                </p>
                                            </div>
                                        </button>
                                    </CardHeader>

                                    {expanded && (
                                        <CardContent className="pt-0">
                                            <div className="space-y-1">
                                                {entry.versions.map((v) => (
                                                    <div
                                                        key={v.key}
                                                        className="flex items-center justify-between gap-2 py-1.5 px-2 rounded hover:bg-accent/50 group"
                                                    >
                                                        <div className="flex items-center gap-3 min-w-0 flex-1">
                              <span className="font-mono text-sm shrink-0">
                                v{v.version}
                              </span>
                                                            <span className="text-muted-foreground text-xs truncate">
                                {v.protocols.join(', ')}
                              </span>
                                                        </div>

                                                        <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                                                            <Button
                                                                variant="ghost"
                                                                size="icon"
                                                                className="h-7 w-7"
                                                                onClick={() => void handleExport(v.key)}
                                                                title="Экспортировать"
                                                            >
                                                                <Download className="h-3.5 w-3.5" />
                                                            </Button>
                                                            <Button
                                                                variant="ghost"
                                                                size="icon"
                                                                className="h-7 w-7 text-destructive hover:text-destructive"
                                                                onClick={() => void handleDelete(v.key)}
                                                                title="Удалить"
                                                            >
                                                                <Trash2 className="h-3.5 w-3.5" />
                                                            </Button>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </CardContent>
                                    )}
                                </Card>
                            )
                        })}
                    </div>
                )}
            </div>

            <ImportProfileDialog
                open={importOpen}
                onOpenChange={setImportOpen}
                onImported={() => void loadCatalog()}
            />
        </AppShell>
    )
}

// ============================================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ (вне компонента)
// ============================================================

function pluralizeVersions(
    count: number,
    t: (key: TranslationKey, params?: Record<string, string | number>) => string
): string {
    const mod10 = count % 10
    const mod100 = count % 100
    if (mod10 === 1 && mod100 !== 11) return t('catalog.version.one')
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14))
        return t('catalog.version.few')
    return t('catalog.version.many')
}
