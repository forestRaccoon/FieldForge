'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight, Download, FileUp, Loader2, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { getParameterDefault, makeProfileKey, type Profile } from '@core/models'
import { formatValue, localize } from '@core/values'
import { catalogApi, type ConfigTemplate } from '@lib/api'
import { confirmAction } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Label } from '@components/ui/label'
import { isTemplateNameTaken } from '@components/project/device-values'

/**
 * Шаблоны конфигурации модели: просмотр (все значения отличаются от значений по умолчанию —
 * рядом показано значение по умолчанию), переименование, удаление, экспорт и импорт файлом.
 */
export function TemplatesSection({ code, versions }: { code: string; versions: string[] }) {
    const { t, locale } = useTranslation()
    const showError = useErrorToast()
    const [templates, setTemplates] = useState<ConfigTemplate[] | null>(null)
    const [openId, setOpenId] = useState<string | null>(null)
    const [editing, setEditing] = useState<{ id: string; name: string; description: string } | null>(null)
    const [profiles, setProfiles] = useState<Record<string, Profile>>({})
    const fileRef = useRef<HTMLInputElement>(null)

    const load = useCallback(() => {
        catalogApi
            .templates(code)
            .then((r) => setTemplates(r.templates))
            .catch(showError)
    }, [code, showError])
    useEffect(() => {
        setTemplates(null)
        setOpenId(null)
        setEditing(null)
        load()
    }, [load])

    // Профиль версии шаблона — для названий параметров и значений по умолчанию
    async function toggle(x: ConfigTemplate) {
        if (openId === x.id) return setOpenId(null)
        setOpenId(x.id)
        const key = makeProfileKey(code, x.profileVersion)
        if (profiles[key]) return
        try {
            const { profile } = await catalogApi.profile(key)
            setProfiles((p) => ({ ...p, [key]: profile }))
        } catch {
            // версии нет в каталоге — покажем ключи без названий
        }
    }

    async function saveMeta() {
        if (!editing) return
        try {
            await catalogApi.updateTemplate(code, editing.id, { name: editing.name.trim(), description: editing.description.trim() })
            setEditing(null)
            load()
        } catch (e) {
            showError(e)
        }
    }

    async function remove(x: ConfigTemplate) {
        const ok = await confirmAction({
            title: t('template.delete'),
            description: t('template.deleteConfirm', { name: x.name }),
            confirmText: t('common.delete'),
            destructive: true,
        })
        if (!ok) return
        try {
            await catalogApi.deleteTemplate(code, x.id)
            load()
        } catch (e) {
            showError(e)
        }
    }

    async function importFile(file: File | undefined, overwrite = false, parsed?: unknown): Promise<void> {
        if (!file) return
        let json = parsed
        try {
            json ??= JSON.parse(await file.text())
            const { template } = await catalogApi.importTemplate(code, json, overwrite)
            toast.success(t('template.imported', { name: template.name }))
            load()
        } catch (e) {
            if (!overwrite && isTemplateNameTaken(e)) {
                const name = (json as { template?: { name?: string } })?.template?.name ?? file.name
                const ok = await confirmAction({
                    title: t('template.overwriteTitle'),
                    description: t('template.overwriteText', { name }),
                    confirmText: t('template.overwrite'),
                    destructive: true,
                })
                if (ok) return importFile(file, true, json)
            } else if (e instanceof SyntaxError) {
                toast.error(t('template.badFile'))
            } else {
                showError(e)
            }
        }
    }

    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
                <Label>{t('template.section')}</Label>
                <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                    <FileUp className="h-3.5 w-3.5" />
                    {t('template.import')}
                </Button>
            </div>
            <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                    void importFile(e.target.files?.[0])
                    e.target.value = ''
                }}
            />

            {templates === null ? (
                <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {t('app.loading')}
                </div>
            ) : templates.length === 0 ? (
                <p className="rounded-md border border-dashed px-3 py-3 text-xs text-muted-foreground">{t('template.none')}</p>
            ) : (
                <div className="divide-y rounded-md border">
                    {templates.map((x) => {
                        const profile = profiles[makeProfileKey(code, x.profileVersion)]
                        const entries = Object.entries(x.values)
                        const isOpen = openId === x.id
                        return (
                            <div key={x.id} className="px-3 py-2">
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => void toggle(x)}
                                        aria-expanded={isOpen}
                                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                                    >
                                        <ChevronRight className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', isOpen && 'rotate-90')} />
                                        <span className="min-w-0">
                                            <span className="block truncate text-sm">{x.name}</span>
                                            <span className="block truncate text-xs text-muted-foreground">
                                                v{x.profileVersion}
                                                {!versions.includes(x.profileVersion) && ` (${t('template.versionMissing')})`} ·{' '}
                                                {t('template.paramCount', { count: entries.length })} ·{' '}
                                                {new Date(x.updatedAt).toLocaleDateString(locale)}
                                                {x.description && ` · ${x.description}`}
                                            </span>
                                        </span>
                                    </button>
                                    <a
                                        href={catalogApi.templateDownloadUrl(code, x.id)}
                                        download=""
                                        title={t('template.export')}
                                        aria-label={t('template.export')}
                                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                                    >
                                        <Download className="h-3.5 w-3.5" />
                                    </a>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-7 w-7"
                                        title={t('template.edit')}
                                        onClick={() => setEditing({ id: x.id, name: x.name, description: x.description })}
                                    >
                                        <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-7 w-7 text-destructive hover:text-destructive"
                                        title={t('template.delete')}
                                        onClick={() => void remove(x)}
                                    >
                                        <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                </div>

                                {editing?.id === x.id && (
                                    <div className="mt-2 space-y-2 rounded-md border bg-muted/30 p-3">
                                        <Input
                                            value={editing.name}
                                            maxLength={100}
                                            placeholder={t('template.name')}
                                            aria-label={t('template.name')}
                                            onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                                            className="h-8"
                                        />
                                        <Input
                                            value={editing.description}
                                            maxLength={1000}
                                            placeholder={t('template.description')}
                                            aria-label={t('template.description')}
                                            onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                                            className="h-8"
                                        />
                                        <div className="flex justify-end gap-2">
                                            <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
                                                {t('common.cancel')}
                                            </Button>
                                            <Button size="sm" onClick={() => void saveMeta()} disabled={!editing.name.trim()}>
                                                {t('common.apply')}
                                            </Button>
                                        </div>
                                    </div>
                                )}

                                {isOpen && (
                                    <div className="mt-2 max-h-72 overflow-auto rounded-md border">
                                        <table className="w-full text-xs">
                                            <thead className="sticky top-0 bg-muted/90 text-left uppercase tracking-wide text-muted-foreground backdrop-blur">
                                                <tr>
                                                    <th className="px-2 py-1 font-medium">{t('template.col.parameter')}</th>
                                                    <th className="px-2 py-1 font-medium">{t('template.col.default')}</th>
                                                    <th className="px-2 py-1 font-medium">{t('template.col.template')}</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {entries.map(([key, value]) => {
                                                    const p = profile?.configuration.parameters.find((q) => q.key === key)
                                                    const d = p ? getParameterDefault(p) : undefined
                                                    return (
                                                        <tr key={key} className="border-t border-border/40">
                                                            <td className="px-2 py-1">{p ? localize(p.name, locale) : key}</td>
                                                            <td className="px-2 py-1 font-mono text-muted-foreground">
                                                                {p && d !== undefined ? formatValue(p, d, locale).text : '—'}
                                                            </td>
                                                            <td className="bg-status-warning/10 px-2 py-1 font-mono font-medium">
                                                                {p ? formatValue(p, value, locale).text : String(value)}
                                                            </td>
                                                        </tr>
                                                    )
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        )
                    })}
                </div>
            )}
            <p className="text-xs text-muted-foreground">{t('template.hint')}</p>
        </div>
    )
}
