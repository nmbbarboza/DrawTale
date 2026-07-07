'use strict'

const { z } = require('zod')
const { LIMITS } = require('../lib/businessRules')

const ageRatingEnum = z.enum([
  'GENERAL',
  'TEEN',
  'MATURE',
  'general',
  'teen',
  'mature',
  'all',
  '12+',
  '16+',
  '18+',
])

const CreateNovelSchema = z.object({
  title: z
    .string()
    .min(1, 'Título obrigatório')
    .max(LIMITS.MAX_TITLE_LENGTH),
  genre: z.string().max(50).optional(),
  description: z.string().max(LIMITS.MAX_SYNOPSIS_LENGTH).optional(),
  orientation: z.enum(['vertical', 'horizontal']).optional(),
  ageRating: ageRatingEnum.optional(),
})

const UpdateNovelSchema = z
  .object({
    title: z.string().min(1).max(LIMITS.MAX_TITLE_LENGTH).optional(),
    synopsis: z.string().max(LIMITS.MAX_SYNOPSIS_LENGTH).optional(),
    description: z.string().max(LIMITS.MAX_SYNOPSIS_LENGTH).optional().nullable(),
    genre: z.string().max(50).optional().nullable(),
    ageRating: ageRatingEnum.optional().nullable(),
    coverUrl: z.string().url().max(500).optional().nullable(),
    coverImageUrl: z.string().max(500).optional().nullable(),
    tags: z
      .array(z.string().max(30))
      .max(LIMITS.MAX_TAG_COUNT)
      .optional()
      .nullable(),
    orientation: z.enum(['vertical', 'horizontal']).optional(),
    language: z.string().max(20).optional().nullable(),
    visibility: z.enum(['private', 'public']).optional().nullable(),
    readingStructure: z.enum(['continuous', 'anthology']).optional().nullable(),
    localProjectId: z.string().max(64).optional().nullable(),
  })
  .strict()

const PublishNovelSchema = z.object({
  title: z.string().min(1).max(LIMITS.MAX_TITLE_LENGTH),
  description: z.string().max(LIMITS.MAX_SYNOPSIS_LENGTH).optional(),
  genre: z.string().max(50).optional().nullable(),
  tags: z.array(z.string().max(30)).max(LIMITS.MAX_TAG_COUNT).optional(),
  ageRating: z.string().max(30).optional(),
  language: z.string().max(20).optional(),
  status: z.enum(['draft', 'published']).optional(),
  visibility: z.enum(['private', 'public']).optional(),
  readingStructure: z.enum(['continuous', 'anthology']).optional(),
  thumbnail: z.string().url().max(500).optional().nullable(),
  projectId: z.string().max(64).optional().nullable(),
  novelId: z.union([z.string(), z.number()]).optional().nullable(),
  publishMode: z.enum(['single', 'full']).optional(),
  slideIds: z.array(z.string()).max(LIMITS.MAX_SCENES_PER_NOVEL).optional(),
})

const CreateSceneSchema = z.object({
  title: z.string().min(1).max(LIMITS.MAX_TITLE_LENGTH),
  type: z.enum(['illustration', 'text', 'vn', 'cover']),
  width: z.number().int().min(100).max(4096),
  height: z.number().int().min(100).max(4096),
  orientation: z.enum(['vertical', 'horizontal']),
})

module.exports = {
  CreateNovelSchema,
  UpdateNovelSchema,
  PublishNovelSchema,
  CreateSceneSchema,
}
