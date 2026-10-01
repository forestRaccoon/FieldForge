import fs from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { AppError, LocalizedSchema } from '@core/models'
import { assertSafeSegment, getVendorDir } from '@core/config/paths'
import { profileRegistry, readVendorMeta, saveVendorMeta } from '@core/profiles'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { describeVendor } from '@/app/api/_lib/catalog'

const BodySchema = z
    .object({
        name: z.string().trim().min(1).max(100),
        description: LocalizedSchema.optional(),
        website: z.union([z.literal(''), z.string().trim().url()]).optional(),
    })
    .strict()

const ICON_FILES = ['_vendor.png', '_vendor.jpg', '_vendor.svg', '_vendor.webp', '_vendor.gif']

/** Если _vendor.json был повреждён — логотип на диске не теряем. */
async function findIconOnDisk(code: string): Promise<string | undefined> {
    for (const file of ICON_FILES) {
        try {
            await fs.access(path.join(getVendorDir(code), file))
            return file
        } catch {
            // следующий
        }
    }
    return undefined
}

type Ctx = { params: Promise<{ vendorCode: string }> }

export async function PUT(request: Request, ctx: Ctx) {
    return withErrorHandling(async () => {
        const code = assertSafeSegment((await ctx.params).vendorCode, 'код производителя')
        const body = BodySchema.parse(await readJson(request))

        await profileRegistry.ensureLoaded()
        const entries = profileRegistry.getCatalog().filter((e) => e.vendorCode === code)
        if (entries.length === 0) throw new AppError('not-found', `Производитель не найден: ${code}`, { code })

        const current = await readVendorMeta(code)
        const icon = current.state === 'ok' ? current.meta.icon : await findIconOnDisk(code)

        await saveVendorMeta({
            code,
            name: body.name,
            ...(body.description ? { description: body.description } : {}),
            ...(body.website ? { website: body.website } : {}),
            ...(icon ? { icon } : {}),
        })
        return ok({ vendor: await describeVendor(code, entries) })
    })
}