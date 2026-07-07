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

function normalizeReadingStructure(value) {
  return value === 'anthology' ? 'anthology' : 'continuous'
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
    select: { id: true, status: true, authorId: true, title: true },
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
  const commentId =
    req.resourceId ?? parseBigIntId(req.params.id, 'comment id')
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
    select: { authorId: true, title: true, readingStructure: true },
  })
  if (novel && normalizeReadingStructure(novel.readingStructure) === 'anthology') {
    throw httpError('Rate each chapter separately for anthology works', 400)
  }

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
      userRating: Math.round(score),
    }),
  )
})

const rateScene = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const novelId = parseBigIntId(req.params.id, 'novel id')
  const sceneId = parseBigIntId(req.params.sceneId, 'scene id')
  await assertNovelReadableForInteraction(prisma, novelId, req.user.id)

  const novel = await prisma.visualNovel.findUnique({
    where: { id: novelId },
    select: { authorId: true, title: true, readingStructure: true },
  })
  if (!novel) {
    throw httpError('Visual novel not found', 404)
  }
  if (normalizeReadingStructure(novel.readingStructure) !== 'anthology') {
    throw httpError('This novel uses a single overall rating', 400)
  }

  const scene = await prisma.scene.findFirst({
    where: { id: sceneId, vnId: novelId },
    select: { id: true, title: true },
  })
  if (!scene) {
    throw httpError('Scene not found', 404)
  }

  const score = Number(req.body?.score)
  if (!Number.isFinite(score) || score < 1 || score > 5) {
    throw httpError('score must be between 1 and 5', 400)
  }

  await prisma.sceneRating.upsert({
    where: {
      sceneId_userId: {
        sceneId,
        userId: req.user.id,
      },
    },
    create: { sceneId, userId: req.user.id, score: Math.round(score) },
    update: { score: Math.round(score) },
  })

  if (novel.authorId) {
    void createNotification(prisma, {
      userId: novel.authorId,
      actorId: req.user.id,
      type: 'rating',
      title: scene.title || novel.title,
      message: `${req.user.username} avaliou um capítulo (${Math.round(score)}/5)`,
      novelId,
      referenceId: `scene-rating:${sceneId.toString()}:u:${req.user.id}`,
    }).catch(() => {})
  }

  const agg = await prisma.sceneRating.aggregate({
    where: { sceneId },
    _avg: { score: true },
    _count: { score: true },
  })

  res.json(
    ApiResponse.success({
      sceneId: sceneId.toString(),
      avgRating: Number(agg._avg.score ?? 0),
      ratingsCount: agg._count.score ?? 0,
      userRating: Math.round(score),
    }),
  )
})

const toggleFavourite = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const novelId = parseBigIntId(req.params.id, 'novel id')
  await assertNovelReadableForInteraction(prisma, novelId, req.user.id)
  const where = { novelId_userId: { novelId, userId: req.user.id } }
  const existing = await prisma.novelFavorite.findUnique({ where })
  if (existing) await prisma.novelFavorite.delete({ where })
  else {
    await prisma.novelFavorite.create({ data: { novelId, userId: req.user.id } })
  }
  res.json(ApiResponse.success({ favourited: !existing }))
})

async function toggleNovelReaction(prisma, novelId, userId, type, actorUsername) {
  const novel = await assertNovelReadableForInteraction(prisma, novelId, userId)
  const where = { novelId_userId: { novelId, userId } }
  const existing = await prisma.novelReaction.findUnique({ where })
  let reaction = null

  if (existing) {
    if (existing.type === type) {
      await prisma.novelReaction.delete({ where })
    } else {
      await prisma.novelReaction.update({ where, data: { type } })
      reaction = type
    }
  } else {
    await prisma.novelReaction.create({ data: { novelId, userId, type } })
    reaction = type
  }

  if (type === 'like' && reaction === 'like' && novel?.authorId && actorUsername) {
    void createNotification(prisma, {
      userId: novel.authorId,
      actorId: userId,
      type: 'like',
      title: novel.title,
      message: `${actorUsername} gostou da tua obra`,
      novelId,
      referenceId: `like:${novelId.toString()}:u:${userId}`,
    }).catch(() => {})
  }

  const [likeCount, dislikeCount] = await Promise.all([
    prisma.novelReaction.count({ where: { novelId, type: 'like' } }),
    prisma.novelReaction.count({ where: { novelId, type: 'dislike' } }),
  ])

  return {
    reaction,
    likeCount,
    dislikeCount,
    reactionScore: scoreFromReactions(likeCount, dislikeCount),
  }
}

function scoreFromReactions(likes, dislikes) {
  const total = Number(likes ?? 0) + Number(dislikes ?? 0)
  if (total <= 0) return 0
  return Math.round((Number(likes) / total) * 50) / 10
}

const toggleNovelLike = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const novelId = parseBigIntId(req.params.id, 'novel id')
  try {
    const payload = await toggleNovelReaction(
      prisma,
      novelId,
      req.user.id,
      'like',
      req.user.username,
    )
    res.json(ApiResponse.success({ ...payload, liked: payload.reaction === 'like' }))
  } catch (err) {
    if (err?.code === 'P2021' || err?.code === 'P2022') {
      throw httpError('Database schema out of date (novel reactions). Run db:align-reactions.', 500)
    }
    throw err
  }
})

const toggleNovelDislike = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const novelId = parseBigIntId(req.params.id, 'novel id')
  try {
    const payload = await toggleNovelReaction(
      prisma,
      novelId,
      req.user.id,
      'dislike',
      req.user.username,
    )
    res.json(
      ApiResponse.success({ ...payload, disliked: payload.reaction === 'dislike' }),
    )
  } catch (err) {
    if (err?.code === 'P2021' || err?.code === 'P2022') {
      throw httpError('Database schema out of date (novel reactions). Run db:align-reactions.', 500)
    }
    throw err
  }
})

module.exports = {
  listNovelComments,
  createNovelComment,
  toggleCommentLike,
  deleteComment,
  rateNovel,
  rateScene,
  toggleFavourite,
  toggleNovelLike,
  toggleNovelDislike,
}
