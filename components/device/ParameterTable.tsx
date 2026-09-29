'use client'

import { useMemo, useState } from 'react'
import { Search, X, Hash } from 'lucide-react'
import type { Profile, ProfileParameter } from '@core/models'
import { useProjectStore, useUIStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { Tabs, TabsList, TabsTrigger } from '@components/ui/tabs'
import { Input } from '@components/ui/input'
import { Button } from '@components/ui/button'
import { ParameterToolbar } from './ParameterToolbar'
import { ParameterGroup } from './ParameterGroup'
import { ParameterRow } from './ParameterRow'
import type { SectionName } from '@core/device'

// =============================================================================
// КОНСТАНТЫ
// =============================================================================

const EMPTY_EDITED_VALUES: Record<string, number> = {}

const SECTION_ORDER: SectionName[] = [
    'configuration',
    'monitoring',
    'communication',
]

// =============================================================================
// ТИПЫ
// =============================================================================

interface ParameterTableProps {
    deviceId: string
}

// =============================================================================
// КОМПОНЕНТ
// =============================================================================

export function ParameterTable({ deviceId }: ParameterTableProps) {
    const { t } = useTranslation()

    const device = useProjectStore((s) =>
        s.project?.devices.find((d) => d.id === deviceId)
    )
    const profiles = useProjectStore((s) => s.profiles)
    const activeSection = useProjectStore((s) => s.activeSection)
    const setActiveSection = useProjectStore((s) => s.setActiveSection)
    const editedValues = useProjectStore(
        (s) => s.editedValues[deviceId] ?? EMPTY_EDITED_VALUES
    )

    const addressFormat = useUIStore((s) => s.addressFormat)
    const toggleAddressFormat = useUIStore((s) => s.toggleAddressFormat)

    const [search, setSearch] = useState('')

    const profile: Profile | null =
        device?.status === 'identified'
            ? profiles[device.profileRef] ?? null
            : null

    // ===========================================================================
    // ГРУППИРОВКА
    // ===========================================================================

    const sectionData = useMemo(() => {
        if (!profile) return null

        const result = {} as Record<
            SectionName,
            {
                groups: Array<{
                    id: string
                    name: { ru: string; en: string }
                    advanced: boolean
                    parameters: ProfileParameter[]
                    editedCount: number
                }>
            }
        >

        for (const sectionName of SECTION_ORDER) {
            const section = profile[sectionName]
            const groupsWithParams = section.groups.map((group) => {
                const params = section.parameters.filter((p) => p.group === group.id)
                const editedCount = params.filter(
                    (p) => editedValues[p.key] !== undefined
                ).length

                return {
                    id: group.id,
                    name: group.name,
                    advanced: group.advanced ?? false,
                    parameters: params,
                    editedCount,
                }
            })

            result[sectionName] = { groups: groupsWithParams }
        }

        return result
    }, [profile, editedValues])

    // ===========================================================================
    // ПОИСК
    // ===========================================================================

    const searchResults = useMemo(() => {
        if (!profile || !search.trim()) return null
        const query = search.trim().toLowerCase()

        const grouped: Record<SectionName, ProfileParameter[]> = {
            configuration: [],
            monitoring: [],
            communication: [],
        }

        for (const sectionName of SECTION_ORDER) {
            for (const param of profile[sectionName].parameters) {
                if (matchesQuery(param, query)) {
                    grouped[sectionName].push(param)
                }
            }
        }

        const total = SECTION_ORDER.reduce(
            (sum, s) => sum + grouped[s].length,
            0
        )

        return { grouped, total }
    }, [profile, search])

    // ===========================================================================
    // ПРОВЕРКИ
    // ===========================================================================

    if (!device) return null

    if (device.status !== 'identified') {
        return (
            <div className="flex items-center justify-center h-full text-muted-foreground">
                <div className="text-center">
                    <p className="mb-2">{t('device.notIdentified')}</p>
                    <p className="text-sm">{t('device.assignProfileHint')}</p>
                </div>
            </div>
        )
    }

    if (!profile) {
        return (
            <div className="flex items-center justify-center h-full text-muted-foreground text-sm text-center px-4">
                {t('device.profileNotFound')}
                <br />
                <span className="font-mono text-xs">{device.profileRef}</span>
            </div>
        )
    }

    if (!sectionData) return null

    const isSearching = search.trim().length > 0

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    return (
        <div className="flex flex-col h-full">
            {/* Заголовок */}
            <div className="px-4 py-3 border-b bg-card shrink-0">
                <div className="flex items-center justify-between mb-3">
                    <div>
                        <h2 className="font-medium">{device.name}</h2>
                        <p className="text-xs text-muted-foreground">
                            {profile.vendor} {profile.model} v{profile.version}
                        </p>
                    </div>
                </div>

                {/* Поиск + переключатель формата адреса */}
                <div className="flex gap-2 mb-3">
                    <div className="relative flex-1">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                        <Input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder={t('parameter.searchPlaceholder')}
                            className="pl-9 pr-9 h-8 text-sm"
                        />
                        {isSearching && (
                            <button
                                type="button"
                                onClick={() => setSearch('')}
                                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-accent"
                                title={t('parameter.clearSearch')}
                            >
                                <X className="h-3.5 w-3.5 text-muted-foreground" />
                            </button>
                        )}
                    </div>

                    <Button
                        variant="outline"
                        size="sm"
                        className="h-8 px-3 shrink-0"
                        onClick={toggleAddressFormat}
                        title={t('parameter.toggleAddressFormat')}
                    >
                        <Hash className="h-3.5 w-3.5 mr-1" />
                        <span className="font-mono text-xs">
              {addressFormat === 'dec' ? 'DEC' : 'HEX'}
            </span>
                    </Button>
                </div>

                {/* Табы — при поиске скрываем */}
                {!isSearching && (
                    <Tabs
                        value={activeSection}
                        onValueChange={(v) => setActiveSection(v as SectionName)}
                    >
                        <TabsList>
                            <TabsTrigger value="configuration">
                                {t('parameter.configuration')}
                            </TabsTrigger>
                            <TabsTrigger value="monitoring">
                                {t('parameter.monitoring')}
                            </TabsTrigger>
                            <TabsTrigger value="communication">
                                {t('parameter.communication')}
                            </TabsTrigger>
                        </TabsList>
                    </Tabs>
                )}

                {isSearching && searchResults && (
                    <div className="text-xs text-muted-foreground">
                        {t('parameter.searchResults', { count: searchResults.total })}
                    </div>
                )}
            </div>

            {/* Тулбар — при поиске скрываем */}
            {!isSearching && (
                <ParameterToolbar deviceId={deviceId} section={activeSection} />
            )}

            {/* Содержимое */}
            <div className="flex-1 overflow-auto pr-2">
                {isSearching && searchResults ? (
                    searchResults.total === 0 ? (
                        <div className="p-8 text-center text-muted-foreground text-sm">
                            {t('parameter.nothingFound')}
                        </div>
                    ) : (
                        <div>
                            {SECTION_ORDER.map((section) => {
                                const params = searchResults.grouped[section]
                                if (params.length === 0) return null
                                return (
                                    <div key={section}>
                                        <div className="px-4 py-2 bg-muted/40 border-b border-t text-xs font-medium uppercase tracking-wide flex items-center justify-between">
                                            <span>{t(`parameter.${section}`)}</span>
                                            <span className="text-muted-foreground">
                        {params.length}
                      </span>
                                        </div>
                                        {params.map((p) => (
                                            <ParameterRow
                                                key={p.key}
                                                deviceId={deviceId}
                                                parameter={p}
                                            />
                                        ))}
                                    </div>
                                )
                            })}
                        </div>
                    )
                ) : (
                    sectionData[activeSection].groups.map((group) => (
                        <ParameterGroup
                            key={group.id}
                            deviceId={deviceId}
                            group={{
                                id: group.id,
                                name: group.name,
                                advanced: group.advanced,
                            }}
                            parameters={group.parameters}
                            editedCount={group.editedCount}
                        />
                    ))
                )}
            </div>
        </div>
    )
}

// =============================================================================
// ПОИСК
// =============================================================================

function matchesQuery(param: ProfileParameter, query: string): boolean {
    if (param.key.toLowerCase().includes(query)) return true
    if (param.name.ru.toLowerCase().includes(query)) return true
    if (param.name.en.toLowerCase().includes(query)) return true
    if (param.description?.ru.toLowerCase().includes(query)) return true
    if (param.description?.en.toLowerCase().includes(query)) return true
    if (String(param.address).includes(query)) return true

    const hex = param.address.toString(16)
    if (hex.includes(query)) return true
    if (`0x${hex}`.includes(query)) return true

    return false
}