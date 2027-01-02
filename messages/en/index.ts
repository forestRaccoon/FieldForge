import type { Translations } from '@/messages/types'
import type { ru } from '@/messages/ru'
import { commonEn } from './common'
import { errorsEn } from './errors'
import { connectionEn } from './connection'
import { projectEn } from './project'
import { deviceEn } from './device'
import { parameterEn } from './parameter'
import { workspaceEn } from './workspace'
import { setupEn } from './setup'
import { tableEn } from './table'
import { catalogEn } from './catalog'
import { toolsEn } from './tools'
import { deviceToolsEn } from './deviceTools'
import { canvasEn } from './canvas'
import { templateEn } from './template'
import { commissioningEn } from './commissioning'
import { diagnosticsEn } from './diagnostics'
import { reportEn } from './report'
import { benchEn } from './bench'
import { simulationEn } from './simulation'

export const en: Translations<typeof ru> = {
    ...commonEn,
    ...errorsEn,
    ...connectionEn,
    ...projectEn,
    ...deviceEn,
    ...parameterEn,
    ...workspaceEn,
    ...setupEn,
    ...tableEn,
    ...catalogEn,
    ...toolsEn,
    ...deviceToolsEn,
    ...canvasEn,
    ...templateEn,
    ...commissioningEn,
    ...diagnosticsEn,
    ...reportEn,
    ...benchEn,
    ...simulationEn,
}