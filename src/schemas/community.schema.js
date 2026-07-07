'use strict'

const { z } = require('zod')

const imageUrlField = z
  .string()
  .max(500)
  .refine(
    (v) => /^https?:\/\//i.test(v) || v.startsWith('/uploads/'),
    { message: 'URL de imagem inválida' },
  )

const CreatePostSchema = z.object({
  title: z.string().min(1, 'Título obrigatório').max(200).trim(),
  body: z.string().min(1, 'Corpo obrigatório').max(10000).trim(),
  imageUrl: imageUrlField.optional().nullable(),
})

const UpdatePostSchema = z.object({
  title: z.string().min(1).max(200).trim().optional(),
  body: z.string().min(1).max(10000).trim().optional(),
  imageUrl: imageUrlField.optional().nullable(),
})

const parentIdField = z
  .union([z.string(), z.number(), z.bigint()])
  .optional()
  .nullable()
  .transform((v) => {
    if (v == null || v === '') return null
    const s = String(v).trim()
    return s || null
  })

const CreateCommentSchema = z.object({
  body: z.string().min(1, 'Comentário não pode estar vazio').max(2000).trim(),
  parentId: parentIdField,
})

const UpdateCommentSchema = z.object({
  body: z.string().min(1).max(2000).trim(),
})

module.exports = {
  CreatePostSchema,
  UpdatePostSchema,
  CreateCommentSchema,
  UpdateCommentSchema,
}
