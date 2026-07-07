'use strict'

const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { httpError } = require('../utils/httpError')
const { serializeCommunityPost } = require('../utils/serializePrisma')

const VALID_POST_TYPES = new Set(['ART', 'GRAPHIC_NOVEL', 'FANFIC'])
const VALID_STATUSES = new Set(['draft', 'published', 'archived'])

async function runCommunityQuery(fn) {
  try {
    return await fn()
  } catch (error) {
    const code = String(error?.code ?? '')
    if (code === 'P2021') {
      throw httpError(
        'Community storage is not initialized. Run community_posts SQL migration.',
        503,
      )
    }
    throw error
  }
}

function parseBigIntId(param, label = 'id') {
  try {
    return BigInt(param)
  } catch {
    throw httpError(`Invalid ${label}`, 400)
  }
}

function normalizePostType(raw) {
  const v = typeof raw === 'string' ? raw.trim().toUpperCase() : ''
  if (!VALID_POST_TYPES.has(v)) {
    throw httpError('Invalid postType', 400)
  }
  return v
}

function normalizeStatus(raw) {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (!VALID_STATUSES.has(v)) {
    throw httpError('Invalid status', 400)
  }
  return v
}

const listPosts = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const q = req.query ?? {}
  const typeFilter = q.type ? normalizePostType(q.type) : null
  const rawLimit = Number.parseInt(String(q.limit ?? ''), 10)
  const limit = Number.isFinite(rawLimit)
    ? Math.min(50, Math.max(1, rawLimit))
    : 20

  let cursorId = null
  if (typeof q.cursor === 'string' && q.cursor.trim()) {
    cursorId = parseBigIntId(q.cursor.trim(), 'cursor')
  }

  /** @type {import('@prisma/client').Prisma.CommunityPostWhereInput} */
  const where = {
    status: 'published',
  }
  if (typeFilter) where.postType = typeFilter

  if (cursorId != null) {
    const cursorRow = await runCommunityQuery(() =>
      prisma.editorialPost.findUnique({
        where: { id: cursorId },
        select: { id: true, createdAt: true },
      }),
    )
    if (cursorRow) {
      where.AND = [
        {
          OR: [
            { createdAt: { lt: cursorRow.createdAt } },
            { createdAt: cursorRow.createdAt, id: { lt: cursorRow.id } },
          ],
        },
      ]
    }
  }

  const rows = await runCommunityQuery(() =>
    prisma.editorialPost.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: {
        author: {
          select: {
            id: true,
            username: true,
            avatarUrl: true,
          },
        },
      },
      take: limit + 1,
    }),
  )

  const hasNextPage = rows.length > limit
  const items = (hasNextPage ? rows.slice(0, limit) : rows).map(
    serializeCommunityPost,
  )
  const nextCursor = hasNextPage ? rows[limit - 1].id.toString() : null

  res.json(
    ApiResponse.success({
      items,
      pageInfo: {
        hasNextPage,
        nextCursor,
      },
    }),
  )
})

const createPost = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const b = req.body ?? {}

  const title =
    typeof b.title === 'string' ? b.title.trim().slice(0, 200) : ''
  if (!title) {
    throw httpError('title is required', 400)
  }

  const postType =
    b.postType === undefined ? 'GRAPHIC_NOVEL' : normalizePostType(b.postType)
  const status =
    b.status === undefined ? 'published' : normalizeStatus(b.status)

  let novelId = undefined
  if (b.novelId !== undefined && b.novelId !== null && b.novelId !== '') {
    novelId = parseBigIntId(String(b.novelId), 'novelId')
    const novel = await prisma.visualNovel.findFirst({
      where: { id: novelId, authorId: req.user.id },
      select: { id: true },
    })
    if (!novel) {
      throw httpError('Visual novel not found', 404)
    }
  }

  const row = await runCommunityQuery(() =>
    prisma.editorialPost.create({
      data: {
        title,
        excerpt:
          b.excerpt === undefined
            ? typeof b.description === 'string'
              ? b.description
              : undefined
            : b.excerpt === null
              ? null
              : String(b.excerpt),
        coverImageUrl:
          b.coverImageUrl === undefined
            ? undefined
            : b.coverImageUrl === null
              ? null
              : String(b.coverImageUrl).slice(0, 255),
        postType,
        status,
        authorId: req.user.id,
        novelId,
      },
      include: {
        author: {
          select: {
            id: true,
            username: true,
            avatarUrl: true,
          },
        },
      },
    }),
  )

  res.status(201).json(
    ApiResponse.success({
      post: serializeCommunityPost(row),
    }),
  )
})

const updatePost = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const id = parseBigIntId(req.params.id, 'post id')
  const existing = await runCommunityQuery(() =>
    prisma.editorialPost.findFirst({
      where: { id, authorId: req.user.id },
    }),
  )
  if (!existing) {
    throw httpError('Community post not found', 404)
  }

  const b = req.body ?? {}
  const data = {}

  if (b.title !== undefined) {
    const title = typeof b.title === 'string' ? b.title.trim().slice(0, 200) : ''
    if (!title) throw httpError('title cannot be empty', 400)
    data.title = title
  }
  if (b.excerpt !== undefined || b.description !== undefined) {
    const raw = b.excerpt !== undefined ? b.excerpt : b.description
    data.excerpt = raw === null ? null : String(raw)
  }
  if (b.coverImageUrl !== undefined) {
    data.coverImageUrl =
      b.coverImageUrl === null ? null : String(b.coverImageUrl).slice(0, 255)
  }
  if (b.postType !== undefined) {
    data.postType = normalizePostType(b.postType)
  }
  if (b.status !== undefined) {
    data.status = normalizeStatus(b.status)
  }
  if (b.novelId !== undefined) {
    if (b.novelId === null || b.novelId === '') {
      data.novelId = null
    } else {
      const novelId = parseBigIntId(String(b.novelId), 'novelId')
      const novel = await prisma.visualNovel.findFirst({
        where: { id: novelId, authorId: req.user.id },
        select: { id: true },
      })
      if (!novel) {
        throw httpError('Visual novel not found', 404)
      }
      data.novelId = novelId
    }
  }

  if (Object.keys(data).length === 0) {
    return res.json(
      ApiResponse.success({
        post: serializeCommunityPost(existing),
      }),
    )
  }

  const row = await runCommunityQuery(() =>
    prisma.editorialPost.update({
      where: { id },
      data,
      include: {
        author: {
          select: {
            id: true,
            username: true,
            avatarUrl: true,
          },
        },
      },
    }),
  )

  res.json(
    ApiResponse.success({
      post: serializeCommunityPost(row),
    }),
  )
})

module.exports = {
  listPosts,
  createPost,
  updatePost,
}
