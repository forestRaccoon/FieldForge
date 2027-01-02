import { commonRu } from './common'
import { errorsRu } from './errors'
import { connectionRu } from './connection'
import { projectRu } from './project'
import { deviceRu } from './device'
import { parameterRu } from './parameter'
import { workspaceRu } from './workspace'
import { setupRu } from './setup'
import { tableRu } from './table'
import { catalogRu } from './catalog'
import { toolsRu } from './tools'
import { deviceToolsRu } from './deviceTools'
import { canvasRu } from './canvas'
import { templateRu } from './template'
import { commissioningRu } from './commissioning'
import { diagnosticsRu } from './diagnostics'
import { reportRu } from './report'
import { benchRu } from './bench'
import { simulationRu } from './simulation'

export const ru = {
    ...commonRu,
    ...errorsRu,
    ...connectionRu,
    ...projectRu,
    ...deviceRu,
    ...parameterRu,
    ...workspaceRu,
    ...setupRu,
    ...tableRu,
    ...catalogRu,
    ...toolsRu,
    ...deviceToolsRu,
    ...canvasRu,
    ...templateRu,
    ...commissioningRu,
    ...diagnosticsRu,
    ...reportRu,
    ...benchRu,
    ...simulationRu,
}