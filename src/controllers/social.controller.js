'use strict'

const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { httpError } = require('../utils/httpError')
const { createNotification } = require('../lib/notifications')

function parseBigIntId(param, label = 'id') {
  try {
    return BigInt(param)
  } catch {
    throw httpError(`Invalid ${label}`, 400)
  }
}

function toCommentDto(row, likedByMe = false) {
  return {
    id: row.id.toString(),
    text: row.text,
    createdAt: row.createdAt,
    user: row.user
      ? {
          id: row.user.id,
          username: row.user.username,
          avatarUrl: row.user.avatarUrl ?? null,
        }
      : null,
    parentId: row.parentId != null ? row.parentId.toString() : null,
    replies: [],
    likeCount: row._count?.likes ?? 0,
    likedByMe,
  }
}

async function assertNovelReadableForInteraction(prisma, novelId, userId) {
  const novel = await prisma.visualNovel.findUnique({
    where: { id: novelId },
    select: { id: true, status: true, authorId: true },
  })
  if (!novel) throw httpError('Visual novel not found', 404)
  if (novel.status !== 'published' && novel.authorId !== userId) {
    throw httpError('Visual novel not found', 404)
  }
  return novel
}

const listNovelComments = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const novelId = parseBigIntId(req.params.id, 'novel id')
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1)
  const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit ?? '20'), 10) || 20))
  const skip = (page - 1) * limit

  await assertNovelReadableForInteraction(prisma, novelId, req.user?.id ?? null)

  const rootRows = await prisma.novelComment.findMany({
    where: { novelId, parentId: null },
    include: {
      user: { select: { id: true, username: true, avatarUrl: true } },
      _count: { select: { likes: true } },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip,
    take: limit + 1,
  })

  const hasNextPage = rootRows.length > limit
  const rootItems = hasNextPage ? rootRows.slice(0, limit) : rootRows
  const rootIds = rootItems.map((x) => x.id)
  const replyRows = rootIds.length
    ? await prisma.novelComment.findMany({
        where: { novelId, parentId: { in: rootIds } },
        include: {
          user: { select: { id: true, username: true, avatarUrl: true } },
          _count: { select: { likes: true } },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: Math.max(limit * 5, 50),
      })
    : []
  const items = [...rootItems, ...replyRows]
  const likedMap = new Set()
  if (req.user?.id && items.length) {
    const likes = await prisma.commentLike.findMany({
      where: {
        userId: req.user.id,
        commentId: { in: items.map((x) => x.id) },
      },
      select: { commentId: true },
    })
    for (const l of likes) likedMap.add(l.commentId.toString())
  }

  const map = new Map()
  const roots = []
  for (const row of items) {
    const dto = toCommentDto(row, likedMap.has(row.id.toString()))
    map.set(dto.id, dto)
  }
  for (const dto of map.values()) {
    if (dto.parentId && map.has(dto.parentId)) {
      map.get(dto.parentId).replies.push(dto)
    } else {
      roots.push(dto)
    }
  }

  res.json(
    ApiResponse.success({
      items: roots,
      pageInfo: {
        hasNextPage,
        nextPage: hasNextPage ? page + 1 : null,
      },
    }),
  )
})

const createNovelComment = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const novelId = parseBigIntId(req.params.id, 'novel id')
  await assertNovelReadableForInteraction(prisma, novelId, req.user.id)
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : ''
  if (!text) throw httpError('text is required', 400)
  let parentId = null
  if (req.body?.parentId) {
    parentId = parseBigIntId(req.body.parentId, 'parentId')
    const parent = await prisma.novelComment.findUnique({
      where: { id: parentId },
      select: { id: true, novelId: true },
    })
    if (!parent || parent.novelId !== novelId) {
      throw httpError('Parent comment not found', 404)
    }
  }

  const novel = await prisma.visualNovel.findUnique({
    where: { id: novelId },
    select: { authorId: true, title: true },
  })

  const row = await prisma.novelComment.create({
    data: {
      novelId,
      userId: req.user.id,
      parentId: parentId ?? undefined,
      text: text.slice(0, 2000),
    },
    include: {
      user: { select: { id: true, username: true, avatarUrl: true } },
      _count: { select: { likes: true } },
    },
  })

  if (novel?.authorId) {
    void createNotification(prisma, {
      userId: novel.authorId,
      actorId: req.user.id,
      type: 'comment',
      title: novel.title,
      message: `${req.user.username} comentou na tua obra`,
      novelId,
      referenceId: `comment:${row.id.toString()}`,
    }).catch(() => {})
  }

  res.status(201).json(
    ApiResponse.success({
      comment: toCommentDto(row, false),
    }),
  )
})

const toggleCommentLike = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const commentId = parseBigIntId(req.params.id, 'comment id')
  const existing = await prisma.commentLike.findUnique({
    where: {
      commentId_userId: {
        commentId,
        userId: req.user.id,
      },
    },
  })
  if (existing) {
    await prisma.commentLike.delete({
      where: { commentId_userId: { commentId, userId: req.user.id } },
    })
  } else {
    await prisma.commentLike.create({
      data: { commentId, userId: req.user.id },
    })
  }
  const likeCount = await prisma.commentLike.count({ where: { commentId } })
  res.json(
    ApiResponse.success({
      liked: !existing,
      likeCount,
    }),
  )
})

const deleteComment = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const commentId = parseBigIntId(req.params.id, 'comment id')
  const comment = await prisma.novelComment.findUnique({
    where: { id: commentId },
    include: { novel: { select: { authorId: true } } },
  })
  if (!comment) throw httpError('Comment not found', 404)
  const canDelete =
    req.user.id === comment.userId || req.user.id === comment.novel.authorId
  if (!canDelete) throw httpError('Not allowed', 403)
  await prisma.novelComment.delete({ where: { id: commentId } })
  res.json(ApiResponse.success({ deleted: true, id: commentId.toString() }))
})

const rateNovel = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const novelId = parseBigIntId(req.params.id, 'novel id')
  await assertNovelReadableForInteraction(prisma, novelId, req.user.id)
  const score = Number(req.body?.score)
  if (!Number.isFinite(score) || score < 1 || score > 5) {
    throw httpError('score must be between 1 and 5', 400)
  }
  const novel = await prisma.visualNovel.findUnique({
    where: { id: novelId },
    select: { authorId: true, title: true },
  })

  await prisma.novelRating.upsert({
    where: {
      novelId_userId: {
        novelId,
        userId: req.user.id,
      },
    },
    create: { novelId, userId: req.user.id, score: Math.round(score) },
    update: { score: Math.round(score) },
  })

  if (novel?.authorId) {
    void createNotification(prisma, {
      userId: novel.authorId,
      actorId: req.user.id,
      type: 'rating',
      title: novel.title,
      message: `${req.user.username} avaliou a tua obra (${Math.round(score)}/5)`,
      novelId,
      referenceId: `rating:${novelId.toString()}:u:${req.user.id}`,
    }).catch(() => {})
  }

  const agg = await prisma.novelRating.aggregate({
    where: { novelId },
    _avg: { score: true },
    _count: { score: true },
  })
  res.json(
    ApiResponse.success({
      avgRating: Number(agg._avg.score ?? 0),
      ratingsCount: agg._count.score ?? 0,
    }),
  )
})

const toggleFavourite = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const novelId = parseBigIntId(req.params.id, 'novel id')
  await assertNovelReadableForInteraction(prisma, novelId, req.user.id)
  const novel = await prisma.visualNovel.findUnique({
    where: { id: novelId },
    select: { authorId: true, title: true },
  })
  const where = { novelId_userId: { novelId, userId: req.user.id } }
  const existing = await prisma.novelFavorite.findUnique({ where })
  if (existing) await prisma.novelFavorite.delete({ where })
  else {
    await prisma.novelFavorite.create({ data: { novelId, userId: req.user.id } })
    if (novel?.authorId) {
      void createNotification(prisma, {
        userId: novel.authorId,
        actorId: req.user.id,
        type: 'like',
        title: novel.title,
        message: `${req.user.username} gostou da tua obra`,
        novelId,
        referenceId: `like:${novelId.toString()}:u:${req.user.id}`,
      }).catch(() => {})
    }
  }
  res.json(ApiResponse.success({ favourited: !existing }))
})

module.exports = {
  listNovelComments,
  createNovelComment,
  toggleCommentLike,
  deleteComment,
  rateNovel,
  toggleFavourite,
}
