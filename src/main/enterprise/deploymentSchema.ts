import * as z from 'zod'

const deploymentUrl = z
  .string()
  .trim()
  .url()
  .refine((value) => {
    const url = URL.parse(value)
    return (
      url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash
    )
  })

export const deploymentSchema = z.object({
  schemaVersion: z.literal(1).optional(),
  orgServerBaseUrl: deploymentUrl.refine((value) => URL.parse(value)?.pathname === '/'),
  orgWebBaseUrl: deploymentUrl.optional(),
  orgRsaPublicKey: z.string().trim().min(1).optional()
})
