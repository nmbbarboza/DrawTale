'use strict'

const { z } = require('zod')
const { LIMITS } = require('../lib/businessRules')

const urlField = z
  .string()
  .max(500)
  .refine(
    (v) =>
      /^https?:\/\//i.test(v) ||
      v.startsWith('/uploads/'),
    { message: 'URL inválida' },
  )

const UpdateProfileSchema = z
  .object({
    bio: z.string().max(LIMITS.MAX_BIO_LENGTH).optional().nullable(),
    avatarUrl: urlField.optional().nullable(),
    bannerUrl: urlField.optional().nullable(),
    displayName: z.string().min(1).max(50).optional(),
  })
  .strict()

const PresenceSchema = z
  .object({
    status: z.enum(['online', 'away', 'offline']),
  })
  .strict()

module.exports = { UpdateProfileSchema, PresenceSchema }
