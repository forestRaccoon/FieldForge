import { z } from 'zod'
import { IsoDateSchema } from './common.schema'
import { ProjectSchema, getUsedProfileKeys, upgradeProjectDocument, PROJECT_FORMAT_VERSION, type Project } from './project.schema'
import { ProfileSchema, getProfileKey, PROFILE_SCHEMA_VERSION, type Profile } from './profile.schema'
import { formatZodIssues, readStringField, type SchemaIssue } from './issues'

export const PACKAGE_KIND = 'field-forge-package'
export const PACKAGE_VERSION = '2.0'

export const ProjectPackageSchema = z
    .object({
        kind: z.literal(PACKAGE_KIND),
        packageVersion: z.literal(PACKAGE_VERSION),
        exportedAt: IsoDateSchema,
        project: ProjectSchema,
        /** Ключ — code@version профиля, сверяется с содержимым. */
        profiles: z.record(z.string(), ProfileSchema),
    })
    .strict()
    .superRefine((pkg, ctx) => {
        for (const [key, profile] of Object.entries(pkg.profiles)) {
            const actual = getProfileKey(profile)
            if (actual !== key) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['profiles', key],
                    message: `Ключ "${key}" не совпадает с профилем ${actual}`,
                })
            }
        }
        for (const key of getUsedProfileKeys(pkg.project)) {
            if (!Object.prototype.hasOwnProperty.call(pkg.profiles, key)) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['profiles'],
                    message: `В пакете нет профиля ${key}, который используют устройства проекта`,
                })
            }
        }
    })

export type ProjectPackage = z.infer<typeof ProjectPackageSchema>

export type PackageParseResult =
    | { ok: true; project: Project; profiles: Profile[] }
    | { ok: false; reason: 'not-a-package' | 'unsupported-version' | 'schema'; issues: SchemaIssue[] }

export function parsePackageDocument(input: unknown): PackageParseResult {
    if (readStringField(input, 'kind') !== PACKAGE_KIND) {
        return {
            ok: false,
            reason: 'not-a-package',
            issues: [{ path: 'kind', message: 'Файл не является пакетом проекта FieldForge' }],
        }
    }

    // Версии проверяем до разбора: на старый пакет — понятные сообщения, а не сотни ошибок схемы.
    const versionIssues: SchemaIssue[] = []
    const packageVersion = readStringField(input, 'packageVersion')
    if (packageVersion !== PACKAGE_VERSION) {
        versionIssues.push({
            path: 'packageVersion',
            message: `Формат пакета ${packageVersion ?? '(не указан)'} не поддерживается, ожидается ${PACKAGE_VERSION}`,
        })
    }
    const record = { ...(input as Record<string, unknown>) }
    record.project = upgradeProjectDocument(record.project)
    const projectVersion = readStringField(record.project, 'formatVersion')
    if (projectVersion !== PROJECT_FORMAT_VERSION) {
        versionIssues.push({
            path: 'project.formatVersion',
            message: `Формат проекта ${projectVersion ?? '(не указан)'} не поддерживается, ожидается ${PROJECT_FORMAT_VERSION}`,
        })
    }
    if (typeof record.profiles === 'object' && record.profiles !== null) {
        for (const [key, value] of Object.entries(record.profiles as Record<string, unknown>)) {
            const v = readStringField(value, 'schemaVersion')
            if (v !== PROFILE_SCHEMA_VERSION) {
                versionIssues.push({
                    path: `profiles.${key}.schemaVersion`,
                    message: `Формат профиля ${v ?? '(не указан)'} не поддерживается, ожидается ${PROFILE_SCHEMA_VERSION}`,
                })
            }
        }
    }
    if (versionIssues.length > 0) {
        return { ok: false, reason: 'unsupported-version', issues: versionIssues }
    }

    const result = ProjectPackageSchema.safeParse(record)
    if (!result.success) {
        return { ok: false, reason: 'schema', issues: formatZodIssues(result.error) }
    }
    return { ok: true, project: result.data.project, profiles: Object.values(result.data.profiles) }
}