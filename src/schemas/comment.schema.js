'use strict'

const { z } = require('zod')
const { LIMITS } = require('../lib/businessRules')

const CreateCommentSchema = z.object({
  body: z
    .string()
    .min(1)
    .max(LIMITS.MAX_COMMENT_LENGTH)
    .trim()
    .optional(),
  text: z
    .string()
    .min(1)
    .max(LIMITS.MAX_COMMENT_LENGTH)
    .trim()
    .optional(),
  parentId: z.union([z.string(), z.number(), z.bigint()]).optional().nullable(),
}).refine((d) => Boolean(d.body || d.text), {
  message: 'Comentário obrigatório',
  path: ['body'],
})

module.exports = { CreateCommentSchema }
