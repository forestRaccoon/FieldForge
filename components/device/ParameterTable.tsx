'use client'

import { useMemo } from 'react'
import type { Profile } from '@core/models'
import { useProjectStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { Tabs, TabsList, TabsTrigger } from '@components/ui/tabs'
import { ParameterToolbar } from './ParameterToolbar'
import { ParameterGroup } from './ParameterGroup'
import type { SectionName } from '@core/device'

// =============================================================================
// КОНСТАНТЫ
// =============================================================================

/**
 * Стабильная ссылка на пустой объект.
 * Нужна, чтобы селектор Zustand не возвращал новый {} при каждом вызове —
 * иначе получаем бесконечный цикл ререндеров.
 */
const EMPTY_EDITED_VALUES: Record<string, number> = {}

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

    const profile: Profile | null =
        device?.status === 'identified'
            ? profiles[device.profileRef] ?? null
            : null

    // ===========================================================================
    // ГРУППИРОВКА ПАРАМЕТРОВ
    // ===========================================================================

    const sectionData = useMemo(() => {
        if (!profile) return null

        const sections: SectionName[] = [
            'configuration',
            'monitoring',
            'communication',
        ]

        const result = {} as Record<
            SectionName,
            {
                groups: Array<{
                    id: string
                    name: { ru: string; en: string }
                    advanced: boolean
                    parameters: typeof profile.configuration.parameters
                    editedCount: number
                }>
            }
        >

        for (const sectionName of sections) {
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

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    return (
        <div className="flex flex-col h-full">
            {/* Заголовок устройства + табы */}
            <div className="px-4 py-3 border-b bg-card shrink-0">
                <div className="flex items-center justify-between mb-3">
                    <div>
                        <h2 className="font-medium">{device.name}</h2>
                        <p className="text-xs text-muted-foreground">
                            {profile.vendor} {profile.model} v{profile.version}
                        </p>
                    </div>
                </div>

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
            </div>

            {/* Тулбар */}
            <ParameterToolbar deviceId={deviceId} section={activeSection} />

            {/* Список групп */}
            <div className="flex-1 overflow-auto">
                {sectionData[activeSection].groups.map((group) => (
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
                ))}
            </div>
        </div>
    )
}