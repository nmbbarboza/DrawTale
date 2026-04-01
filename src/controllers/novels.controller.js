'use strict'

const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { httpError } = require('../utils/httpError')
const { serializeVisualNovel, serializeScene } = require('../utils/serializePrisma')
const { assertUniqueTitleForAuthor } = require('../utils/novelTitleUnique')

function parseBigIntId(param, label = 'id') {
  try {
    return BigInt(param)
  } catch {
    throw httpError(`Invalid ${label}`, 400)
  }
}

/** Public catalogue (published only). */
const getNovels = asyncHandler(async (_req, res) => {
  const prisma = getPrisma()
  const rows = await prisma.visualNovel.findMany({
    where: { status: 'published' },
    orderBy: { updatedAt: 'desc' },
    take: 200,
  })
  res.json(
    ApiResponse.success({
      novels: rows.map(serializeVisualNovel),
    }),
  )
})

/** Current user's novels (auth). */
const list = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const rows = await prisma.visualNovel.findMany({
    where: { authorId: req.user.id },
    orderBy: { updatedAt: 'desc' },
  })
  res.json(
    ApiResponse.success({
      novels: rows.map(serializeVisualNovel),
    }),
  )
})

const getMyNovels = list

/**
 * Public: published novel. Authenticated owner: any status, includes scenes.
 */
const getNovel = asyncHandler(async (req, res) => {
  const id = parseBigIntId(req.params.id, 'novel id')
  const prisma = getPrisma()
  const row = await prisma.visualNovel.findUnique({
    where: { id },
    include: {
      scenes: { orderBy: { orderNumber: 'asc' } },
    },
  })
  if (!row) {
    throw httpError('Visual novel not found', 404)
  }
  const isOwner = req.user && req.user.id === row.authorId
  if (row.status !== 'published' && !isOwner) {
    throw httpError('Visual novel not found', 404)
  }
  const { scenes, ...novel } = row
  res.json(
    ApiResponse.success({
      novel: serializeVisualNovel(novel),
      scenes: scenes.map(serializeScene),
    }),
  )
})

/** @deprecated Prefer getNovel; kept for older callers expecting owner-only detail. */
const getById = asyncHandler(async (req, res) => {
  const id = parseBigIntId(req.params.id, 'novel id')
  const prisma = getPrisma()
  const row = await prisma.visualNovel.findFirst({
    where: { id, authorId: req.user.id },
    include: {
      scenes: { orderBy: { orderNumber: 'asc' } },
    },
  })
  if (!row) {
    throw httpError('Visual novel not found', 404)
  }
  const { scenes, ...novel } = row
  res.json(
    ApiResponse.success({
      novel: serializeVisualNovel(novel),
      scenes: scenes.map(serializeScene),
    }),
  )
})

const create = asyncHandler(async (req, res) => {
  const b = req.body ?? {}
  const title =
    typeof b.title === 'string' ? b.title.trim().slice(0, 200) : ''
  if (!title) {
    throw httpError('title is required', 400)
  }

  let forkedFromId = null
  if (b.forkedFromId != null && b.forkedFromId !== '') {
    forkedFromId = parseBigIntId(String(b.forkedFromId), 'forkedFromId')
  }

  const prisma = getPrisma()
  await assertUniqueTitleForAuthor(prisma, req.user.id, title)

  const row = await prisma.visualNovel.create({
    data: {
      title,
      description:
        typeof b.description === 'string' ? b.description : undefined,
      coverImageUrl:
        typeof b.coverImageUrl === 'string'
          ? b.coverImageUrl.slice(0, 255)
          : undefined,
      authorId: req.user.id,
      orientation:
        typeof b.orientation === 'string'
          ? b.orientation.slice(0, 20)
          : undefined,
      status:
        typeof b.status === 'string' ? b.status.slice(0, 30) : undefined,
      isAdult: typeof b.isAdult === 'boolean' ? b.isAdult : undefined,
      forkedFromId: forkedFromId ?? undefined,
      originalityScore:
        typeof b.originalityScore === 'number' ? b.originalityScore : undefined,
    },
  })

  res.status(201).json(ApiResponse.success({ novel: serializeVisualNovel(row) }))
})

const update = asyncHandler(async (req, res) => {
  const id = parseBigIntId(req.params.id, 'novel id')
  const prisma = getPrisma()

  const existing = await prisma.visualNovel.findFirst({
    where: { id, authorId: req.user.id },
  })
  if (!existing) {
    throw httpError('Visual novel not found', 404)
  }

  const b = req.body ?? {}
  const data = {}

  if (b.title !== undefined) {
    const t = typeof b.title === 'string' ? b.title.trim().slice(0, 200) : ''
    if (!t) throw httpError('title cannot be empty', 400)
    if (t !== existing.title) {
      await assertUniqueTitleForAuthor(prisma, req.user.id, t, id)
    }
    data.title = t
  }
  if (b.description !== undefined) {
    data.description =
      b.description === null ? null : String(b.description)
  }
  if (b.coverImageUrl !== undefined) {
    data.coverImageUrl =
      b.coverImageUrl === null
        ? null
        : String(b.coverImageUrl).slice(0, 255)
  }
  if (b.orientation !== undefined) {
    data.orientation = String(b.orientation).slice(0, 20)
  }
  if (b.status !== undefined) {
    data.status = String(b.status).slice(0, 30)
  }
  if (b.isAdult !== undefined) {
    data.isAdult = Boolean(b.isAdult)
  }
  if (b.originalityScore !== undefined) {
    data.originalityScore = Number(b.originalityScore)
  }
  if (b.forkedFromId !== undefined) {
    if (b.forkedFromId === null || b.forkedFromId === '') {
      data.forkedFromId = null
    } else {
      data.forkedFromId = parseBigIntId(String(b.forkedFromId), 'forkedFromId')
    }
  }

  if (Object.keys(data).length === 0) {
    return res.json(ApiResponse.success({ novel: serializeVisualNovel(existing) }))
  }

  const row = await prisma.visualNovel.update({
    where: { id },
    data,
  })

  res.json(ApiResponse.success({ novel: serializeVisualNovel(row) }))
})

const remove = asyncHandler(async (req, res) => {
  const id = parseBigIntId(req.params.id, 'novel id')
  const prisma = getPrisma()

  const existing = await prisma.visualNovel.findFirst({
    where: { id, authorId: req.user.id },
  })
  if (!existing) {
    throw httpError('Visual novel not found', 404)
  }

  await prisma.visualNovel.delete({ where: { id } })
  res.json(ApiResponse.success({ deleted: true, id: id.toString() }))
})

module.exports = {
  getNovels,
  getMyNovels,
  getNovel,
  list,
  getById,
  create,
  createNovel: create,
  update,
  updateNovel: update,
  remove,
  deleteNovel: remove,
}
