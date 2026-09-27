import { z } from 'zod'
import { ProjectSchema } from './project.schema'
import { ProfileSchema } from './profile.schema'

export const PACKAGE_VERSION = '1.0'

export const ProjectPackageSchema = z.object({
    kind: z.literal('field-forge-package'),
    packageVersion: z.literal(PACKAGE_VERSION),
    exportedAt: z.string().datetime({ offset: false }),
    project: ProjectSchema,
    profiles: z.record(z.string(), ProfileSchema),
})

export type ProjectPackage = z.infer<typeof ProjectPackageSchema>