'use strict'

const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { httpError } = require('../utils/httpError')
const {
  serializeVisualNovel,
  serializeScene,
  serializeVariable,
} = require('../utils/serializePrisma')
const { assertUniqueTitleForAuthor } = require('../utils/novelTitleUnique')
const { deleteVisualNovelById } = require('../utils/deleteVisualNovel')
const {
  resolveViewerKey,
  recordNovelView,
  getNovelViewCountMap,
} = require('../lib/novelViews')
const {
  buildCreatorSupportReport,
  normalizeAgeRating,
} = require('../services/creatorSupport.service')
const { computeAgeRisk } = require('../services/moderation.service')
const {
  scoreNovelForSuggestions,
  diversifyByAuthor,
} = require('../services/recommendation.service')
const { LIMITS, resolveAutoApprovePublish } = require('../lib/businessRules')
const {
  validateNovelForPublish,
  extractSceneThumbnailUrl,
} = require('../lib/validatePublish')
const {
  getNovelSceneMetaMap,
  inferPrimaryContentTypeFromSceneTypes,
  normalizePrimaryContentType,
  normalizeReadingStructure,
  resolveEffectiveReadingStructureFromSceneTypes,
} = require('../lib/novelSceneMeta')

function isSchemaMismatchPrismaError(err) {
  return (
    err &&
    typeof err === 'object' &&
    (err.code === 'P2021' || err.code === 'P2022')
  )
}

function throwSchemaOutOfDate(contextLabel) {
  throw httpError(
    `Database schema out of date (${contextLabel}). Run migrations/schema sync before retrying.`,
    500,
  )
}

function parseBigIntId(param, label = 'id') {
  try {
    return BigInt(param)
  } catch {
    throw httpError(`Invalid ${label}`, 400)
  }
}

function normalizeNovelStatus(rawStatus) {
  if (rawStatus === undefined) return undefined
  const v = String(rawStatus).trim().toLowerCase()
  if (v === 'draft') return 'draft'
  if (v === 'published') return 'published'
  if (v === 'pending_review') return 'pending_review'
  throw httpError('Invalid novel status', 400)
}

/** @param {unknown[]} tagsArr */
function encodeTagsJson(tagsArr) {
  if (!tagsArr?.length) return null
  const cleaned = tagsArr.slice(0, 10).map((x) => String(x).slice(0, 80))
  return JSON.stringify(cleaned)
}

function toNovelCard(row, avgRating = 0, engagementCounts, extras = {}) {
  const id = row.id?.toString?.() ?? String(row.id)
  const likes =
    engagementCounts?.likes?.get(id) ??
    row._count?.favorites ??
    row._count?.likes ??
    0
  const dislikes = engagementCounts?.dislikes?.get(id) ?? 0
  const comments =
    engagementCounts?.comments?.get(id) ?? row._count?.comments ?? 0
  const reactionScore = scoreFromReactions(likes, dislikes)
  return {
    id,
    title: row.title,
    description: row.description,
    coverImageUrl: row.coverImageUrl,
    status: row.status,
    visibility: row.visibility ?? null,
    genre: row.genre ?? null,
    primaryContentType: extras.primaryContentType ?? null,
    featured: Boolean(row.featured),
    featuredOrder: row.featuredOrder ?? null,
    author: row.author
      ? {
          id: row.author.id,
          username: row.author.username,
          avatarUrl: row.author.avatarUrl ?? null,
        }
      : null,
    _count: {
      scenes: row._count?.scenes ?? 0,
      likes,
      dislikes,
      comments,
      views: engagementCounts?.views?.get(id) ?? 0,
    },
    avgRating: reactionScore > 0 ? reactionScore : avgRating,
    reactionScore,
    reads: engagementCounts?.views?.get(id) ?? 0,
    readingStructure:
      extras.effectiveReadingStructure ??
      normalizeReadingStructure(row.readingStructure),
    localProjectId: row.localProjectId ?? null,
    updatedAt: row.updatedAt,
  }
}

function scoreFromReactions(likes, dislikes) {
  const total = Number(likes ?? 0) + Number(dislikes ?? 0)
  if (total <= 0) return 0
  return Math.round((Number(likes) / total) * 50) / 10
}

async function getRatingsAverageMap(prisma, novelIds) {
  if (!novelIds.length) return new Map()
  let grouped
  try {
    grouped = await prisma.novelRating.groupBy({
      by: ['novelId'],
      where: { novelId: { in: novelIds } },
      _avg: { score: true },
    })
  } catch (err) {
    if (isSchemaMismatchPrismaError(err)) throwSchemaOutOfDate('novel ratings')
    throw err
  }
  const map = new Map()
  for (const g of grouped) {
    map.set(g.novelId.toString(), Number(g._avg.score ?? 0))
  }
  return map
}

function isCoverScene(scene) {
  return (scene?.sceneType ?? '').toLowerCase() === 'cover'
}

function countContentScenes(scenes) {
  return (scenes ?? []).filter((scene) => !isCoverScene(scene)).length
}

function resolveReadingStructureForPublish(publishMode, _requested, scenes) {
  if (publishMode === 'single') return 'continuous'
  const sceneTypes = (scenes ?? []).map((scene) => scene?.sceneType)
  if (inferPrimaryContentTypeFromSceneTypes(sceneTypes) === 'mixed') {
    return 'anthology'
  }
  return 'continuous'
}

/** @param {unknown} raw */
function normalizePublishThumbnail(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const value = raw.trim()
  if (value.startsWith('http://') || value.startsWith('https://')) {
    return value.slice(0, 255)
  }
  if (value.startsWith('/')) {
    const base = process.env.PUBLIC_BASE_URL || process.env.BASE_URL || ''
    if (base) {
      return `${String(base).replace(/\/$/, '')}${value}`.slice(0, 255)
    }
    return value.slice(0, 255)
  }
  return null
}

async function getSceneRatingAggMap(prisma, sceneIds) {
  if (!sceneIds.length) return new Map()
  let grouped
  try {
    grouped = await prisma.sceneRating.groupBy({
      by: ['sceneId'],
      where: { sceneId: { in: sceneIds } },
      _avg: { score: true },
      _count: { score: true },
    })
  } catch (err) {
    if (isSchemaMismatchPrismaError(err)) throwSchemaOutOfDate('scene ratings')
    throw err
  }
  const map = new Map()
  for (const g of grouped) {
    map.set(g.sceneId.toString(), {
      avgRating: Number(g._avg.score ?? 0),
      ratingsCount: g._count.score ?? 0,
    })
  }
  return map
}

async function getUserSceneRatingsMap(prisma, sceneIds, userId) {
  if (!userId || !sceneIds.length) return new Map()
  let rows
  try {
    rows = await prisma.sceneRating.findMany({
      where: { sceneId: { in: sceneIds }, userId },
      select: { sceneId: true, score: true },
    })
  } catch (err) {
    if (isSchemaMismatchPrismaError(err)) throwSchemaOutOfDate('scene ratings')
    throw err
  }
  const map = new Map()
  for (const row of rows) {
    map.set(row.sceneId.toString(), row.score)
  }
  return map
}

async function getNovelReactionMaps(prisma, novelIds) {
  const likes = new Map()
  const dislikes = new Map()
  if (!novelIds.length) return { likes, dislikes }

  try {
    const grouped = await prisma.novelReaction.groupBy({
      by: ['novelId', 'type'],
      where: { novelId: { in: novelIds } },
      _count: { _all: true },
    })
    for (const g of grouped) {
      const key = g.novelId.toString()
      const count = Number(g._count?._all ?? 0)
      if (g.type === 'dislike') dislikes.set(key, count)
      else likes.set(key, count)
    }
    return { likes, dislikes }
  } catch (err) {
    if (!isSchemaMismatchPrismaError(err)) throw err
  }

  const favGrouped = await prisma.novelFavorite.groupBy({
    by: ['novelId'],
    where: { novelId: { in: novelIds } },
    _count: { _all: true },
  })
  for (const g of favGrouped) {
    likes.set(g.novelId.toString(), Number(g._count?._all ?? 0))
  }
  return { likes, dislikes }
}

async function getNovelEngagementMaps(prisma, novelIds) {
  const comments = new Map()
  const views = new Map()
  if (!novelIds.length) return { likes: new Map(), dislikes: new Map(), comments, views }

  let comGrouped
  let viewsMap
  let reactionMaps
  try {
    ;[reactionMaps, comGrouped, viewsMap] = await Promise.all([
      getNovelReactionMaps(prisma, novelIds),
      prisma.novelComment.groupBy({
        by: ['novelId'],
        where: { novelId: { in: novelIds } },
        _count: { _all: true },
      }),
      getNovelViewCountMap(prisma, novelIds),
    ])
  } catch (err) {
    if (isSchemaMismatchPrismaError(err))
      throwSchemaOutOfDate('novel engagement counts')
    throw err
  }

  for (const g of comGrouped) comments.set(g.novelId.toString(), Number(g._count?._all ?? 0))
  for (const [id, count] of viewsMap) views.set(id, count)
  return {
    likes: reactionMaps.likes,
    dislikes: reactionMaps.dislikes,
    comments,
    views,
  }
}

/** Public catalogue (+ optional auth for "following"). */
const getNovels = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const q = req.query ?? {}
  const page = Math.max(1, Number.parseInt(String(q.page ?? '1'), 10) || 1)
  const limit = Math.min(50, Math.max(1, Number.parseInt(String(q.limit ?? '20'), 10) || 20))
  const skip = (page - 1) * limit
  const sort = typeof q.sort === 'string' ? q.sort.trim().toLowerCase() : 'recent'
  const search = typeof q.search === 'string' ? q.search.trim() : ''
  const genre = typeof q.genre === 'string' ? q.genre.trim() : ''
  const author = typeof q.author === 'string' ? q.author.trim() : ''
  const featured = String(q.featured ?? '').toLowerCase() === 'true'

  const where = { status: 'published' }
  if (search) {
    const term = search.replace(/^#+/, '').trim()
    where.OR = [
      { title: { contains: term } },
      { description: { contains: term } },
      { tagsJson: { contains: term } },
      { genre: { contains: term } },
      { author: { username: { contains: term } } },
    ]
  }
  if (genre) where.genre = genre
  if (featured) where.featured = true
  if (author) where.author = { username: { equals: author } }

  if (sort === 'following' && req.user?.id) {
    const following = await prisma.userFollow.findMany({
      where: { followerId: req.user.id },
      select: { followingId: true },
    })
    const followingIds = following.map((x) => x.followingId)
    if (!followingIds.length) {
      return res.json(ApiResponse.success({ items: [], pageInfo: { hasNextPage: false } }))
    }
    where.authorId = { in: followingIds }
  }

  const include = {
    author: { select: { id: true, username: true, avatarUrl: true } },
    _count: { select: { scenes: true } },
  }
  const takeForPage = limit + 1
  const orderRecent = featured
    ? [{ featuredOrder: 'asc' }, { updatedAt: 'desc' }]
    : [{ updatedAt: 'desc' }]
  const rowTake =
    sort === 'popular'
      ? Math.min(120, Math.max(limit * 6, takeForPage))
      : takeForPage
  const rows = await prisma.visualNovel.findMany({
    where,
    include,
    orderBy: orderRecent,
    skip,
    take: rowTake,
  })
  const novelIds = rows.map((x) => x.id)
  const [ratingMap, engagement, sceneMeta] = await Promise.all([
    getRatingsAverageMap(prisma, novelIds),
    getNovelEngagementMaps(prisma, novelIds),
    getNovelSceneMetaMap(prisma, novelIds),
  ])
  let items = rows.map((row) => {
    const meta = sceneMeta.get(row.id.toString())
    return toNovelCard(row, ratingMap.get(row.id.toString()) ?? 0, engagement, {
      primaryContentType: meta?.primaryContentType ?? null,
      effectiveReadingStructure: resolveEffectiveReadingStructureFromSceneTypes(
        meta?.sceneTypes,
        row.readingStructure,
      ),
    })
  })

  if (sort === 'popular') {
    items = items.sort((a, b) => {
      const ap = a._count.likes * 2 + a._count.comments + a.avgRating * 10
      const bp = b._count.likes * 2 + b._count.comments + b.avgRating * 10
      return bp - ap
    })
  } else if (sort === 'recent') {
    items = items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
  }

  const pageSlice = items.slice(0, limit + 1)
  const hasNextPage = pageSlice.length > limit
  const pageItems = hasNextPage ? pageSlice.slice(0, limit) : pageSlice
  res.json(
    ApiResponse.success({
      items: pageItems,
      pageInfo: {
        hasNextPage,
        page,
      },
    }),
  )
})

const getSuggestions = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const q = req.query ?? {}
  const limit = Math.min(50, Math.max(1, Number.parseInt(String(q.limit ?? '20'), 10) || 20))
  const where = { status: 'published' }
  const candidateTake = Math.min(120, Math.max(limit * 4, 40))
  const rows = await prisma.visualNovel.findMany({
    where,
    include: {
      author: { select: { id: true, username: true, avatarUrl: true } },
      _count: { select: { scenes: true } },
    },
    orderBy: { updatedAt: 'desc' },
    take: candidateTake,
  })
  const novelIds = rows.map((x) => x.id)
  const [ratingMap, engagement, sceneMeta] = await Promise.all([
    getRatingsAverageMap(prisma, novelIds),
    getNovelEngagementMaps(prisma, novelIds),
    getNovelSceneMetaMap(prisma, novelIds),
  ])

  const followedAuthorIds = new Set()
  const genres = new Set()
  if (req.user?.id) {
    const [following, favs] = await Promise.all([
      prisma.userFollow.findMany({
        where: { followerId: req.user.id },
        select: { followingId: true },
      }),
      prisma.novelFavorite.findMany({
        where: { userId: req.user.id },
        include: { novel: { select: { genre: true } } },
        take: 100,
      }),
    ])
    for (const f of following) followedAuthorIds.add(f.followingId)
    for (const f of favs) {
      if (f.novel?.genre) genres.add(String(f.novel.genre).toLowerCase())
    }
  }

  const scored = rows
    .map((row) => {
      const meta = sceneMeta.get(row.id.toString())
      return toNovelCard(row, ratingMap.get(row.id.toString()) ?? 0, engagement, {
        primaryContentType: meta?.primaryContentType ?? null,
        effectiveReadingStructure: resolveEffectiveReadingStructureFromSceneTypes(
          meta?.sceneTypes,
          row.readingStructure,
        ),
      })
    })
    .map((item) => ({
      item,
      score: scoreNovelForSuggestions(item, { followedAuthorIds, genres }),
    }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item)

  const items = diversifyByAuthor(scored, 2).slice(0, limit)
  res.json(ApiResponse.success({ items }))
})

const publishCheck = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const userId = req.user.id
  const novelId = req.params.id ? parseBigIntId(req.params.id, 'novel id') : null
  const body = req.body ?? {}

  let scenesCount = 0
  if (novelId) {
    const [novel, scenes] = await Promise.all([
      prisma.visualNovel.findFirst({ where: { id: novelId, authorId: userId } }),
      prisma.scene.count({ where: { vnId: novelId } }),
    ])
    if (!novel) throw httpError('Visual novel not found', 404)
    scenesCount = scenes
  }

  const report = buildCreatorSupportReport({
    title: body.title,
    description: body.description,
    tags: body.tags,
    ageRating: body.ageRating,
    scenesCount,
  })
  res.json(ApiResponse.success({ report }))
})

/** Current user's novels (auth). */
const list = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const rows = await prisma.visualNovel.findMany({
    where: { authorId: req.user.id },
    include: {
      author: { select: { id: true, username: true, avatarUrl: true } },
      _count: { select: { scenes: true } },
    },
    orderBy: { updatedAt: 'desc' },
  })
  const novelIds = rows.map((x) => x.id)
  const [ratingMap, engagement, sceneMeta] = await Promise.all([
    getRatingsAverageMap(prisma, novelIds),
    getNovelEngagementMaps(prisma, novelIds),
    getNovelSceneMetaMap(prisma, novelIds),
  ])
  res.json(
    ApiResponse.success({
      items: rows.map((x) => {
        const meta = sceneMeta.get(x.id.toString())
        return toNovelCard(x, ratingMap.get(x.id.toString()) ?? 0, engagement, {
          primaryContentType: meta?.primaryContentType ?? null,
          effectiveReadingStructure: resolveEffectiveReadingStructureFromSceneTypes(
            meta?.sceneTypes,
            x.readingStructure,
          ),
        })
      }),
    }),
  )
})

const getMyNovels = list

/** Recent social interactions on the current user's novels (reactions, favourites, comments, ratings). */
const getMyActivity = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const userId = req.user.id
  const limit = Math.min(Number(req.query.limit ?? 20), 50)

  const novels = await prisma.visualNovel.findMany({
    where: { authorId: userId },
    select: { id: true, title: true },
  })

  const novelIds = novels.map((n) => n.id)
  if (!novelIds.length) {
    return res.json(ApiResponse.success([]))
  }

  const take = Math.max(limit, 1)
  const [reactions, favourites, comments, ratings] = await Promise.all([
    prisma.novelReaction
      .findMany({
        where: { novelId: { in: novelIds } },
        orderBy: { createdAt: 'desc' },
        take,
        include: {
          user: { select: { id: true, username: true } },
          novel: { select: { title: true } },
        },
      })
      .catch((err) => {
        if (err?.code === 'P2021' || err?.code === 'P2022') return []
        throw err
      }),
    prisma.novelFavorite.findMany({
      where: { novelId: { in: novelIds } },
      orderBy: { createdAt: 'desc' },
      take,
      include: {
        user: { select: { id: true, username: true } },
        novel: { select: { title: true } },
      },
    }),
    prisma.novelComment.findMany({
      where: { novelId: { in: novelIds } },
      orderBy: { createdAt: 'desc' },
      take,
      include: {
        user: { select: { id: true, username: true } },
        novel: { select: { title: true } },
      },
    }),
    prisma.novelRating.findMany({
      where: { novelId: { in: novelIds } },
      orderBy: { createdAt: 'desc' },
      take,
      include: {
        user: { select: { id: true, username: true } },
        novel: { select: { title: true } },
      },
    }),
  ])

  const nt = (/** @type {string | undefined} */ t) => String(t ?? '')

  const activity = [
    ...reactions.map((r) => ({
      type: r.type === 'dislike' ? 'dislike' : 'like',
      actorName: r.user?.username ?? 'Alguém',
      novelTitle: nt(r.novel?.title),
      description:
        r.type === 'dislike'
          ? `não gostou de "${nt(r.novel?.title)}"`
          : `gostou de "${nt(r.novel?.title)}"`,
      createdAt: r.createdAt,
    })),
    ...favourites.map((f) => ({
      type: 'favourite',
      actorName: f.user?.username ?? 'Alguém',
      novelTitle: nt(f.novel?.title),
      description: `guardou "${nt(f.novel?.title)}" na biblioteca`,
      createdAt: f.createdAt,
    })),
    ...comments.map((c) => ({
      type: 'comment',
      actorName: c.user?.username ?? 'Alguém',
      novelTitle: nt(c.novel?.title),
      description: `comentou em "${nt(c.novel?.title)}": "${nt(c.text).slice(0, 60)}${
        nt(c.text).length > 60 ? '…' : ''
      }"`,
      createdAt: c.createdAt,
    })),
    ...ratings.map((r) => ({
      type: 'rating',
      actorName: r.user?.username ?? 'Alguém',
      novelTitle: nt(r.novel?.title),
      description: `avaliou "${nt(r.novel?.title)}"`,
      createdAt: r.createdAt,
    })),
  ]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, limit)

  res.json(ApiResponse.success(activity))
})

/**
 * Public: published novel. Authenticated owner: any status, includes scenes.
 */
const getNovel = asyncHandler(async (req, res) => {
  const id = parseBigIntId(req.params.id, 'novel id')
  const prisma = getPrisma()
  const row = await prisma.visualNovel.findUnique({
    where: { id },
    include: {
      author: { select: { id: true, username: true, avatarUrl: true } },
      scenes: { orderBy: { orderNumber: 'asc' } },
      variables: { orderBy: { name: 'asc' } },
      _count: { select: { scenes: true } },
    },
  })
  if (!row) {
    throw httpError('Visual novel not found', 404)
  }
  const isOwner = req.user && req.user.id === row.authorId
  if (row.status !== 'published' && !isOwner) {
    throw httpError('Visual novel not found', 404)
  }
  const avg = await prisma.novelRating.aggregate({
    where: { novelId: row.id },
    _avg: { score: true },
    _count: { score: true },
  }).catch((err) => {
    if (isSchemaMismatchPrismaError(err)) throwSchemaOutOfDate('novel rating aggregate')
    throw err
  })
  const engagement = await getNovelEngagementMaps(prisma, [row.id])
  let isFavourited = false
  let isFollowingAuthor = false
  let userReaction = null
  if (req.user?.id) {
    const [favRow, followRow, reactionRow] = await Promise.all([
      prisma.novelFavorite.findUnique({
        where: {
          novelId_userId: {
            novelId: row.id,
            userId: req.user.id,
          },
        },
        select: { id: true },
      }),
      prisma.userFollow.findUnique({
        where: {
          followerId_followingId: {
            followerId: req.user.id,
            followingId: row.authorId,
          },
        },
        select: { followerId: true },
      }),
      prisma.novelReaction
        .findUnique({
          where: {
            novelId_userId: {
              novelId: row.id,
              userId: req.user.id,
            },
          },
          select: { type: true },
        })
        .catch((err) => {
          if (isSchemaMismatchPrismaError(err)) return null
          throw err
        }),
    ])
    isFavourited = Boolean(favRow)
    isFollowingAuthor = Boolean(followRow)
    userReaction =
      reactionRow?.type === 'like' || reactionRow?.type === 'dislike'
        ? reactionRow.type
        : null
  }

  const sceneTypes = (row.scenes ?? []).map((scene) => scene.sceneType)
  const effectiveReadingStructure = resolveEffectiveReadingStructureFromSceneTypes(
    sceneTypes,
    row.readingStructure,
  )
  const sceneIds = (row.scenes ?? []).map((s) => s.id)
  let userNovelRating = null
  let userSceneRatingsMap = new Map()
  let sceneRatingAggMap = new Map()

  if (req.user?.id) {
    if (effectiveReadingStructure === 'continuous') {
      const ratingRow = await prisma.novelRating.findUnique({
        where: {
          novelId_userId: {
            novelId: row.id,
            userId: req.user.id,
          },
        },
        select: { score: true },
      }).catch((err) => {
        if (isSchemaMismatchPrismaError(err)) throwSchemaOutOfDate('novel rating')
        throw err
      })
      userNovelRating = ratingRow?.score ?? null
    } else if (sceneIds.length) {
      userSceneRatingsMap = await getUserSceneRatingsMap(
        prisma,
        sceneIds,
        req.user.id,
      )
      sceneRatingAggMap = await getSceneRatingAggMap(prisma, sceneIds)
    }
  } else if (effectiveReadingStructure === 'anthology' && sceneIds.length) {
    sceneRatingAggMap = await getSceneRatingAggMap(prisma, sceneIds)
  }

  if (row.status === 'published') {
    const viewerKey = resolveViewerKey(req)
    if (viewerKey) {
      try {
        await recordNovelView(prisma, row.id, {
          userId: req.user?.id ?? null,
          viewerKey,
          skipIfAuthorId: row.authorId,
        })
      } catch (err) {
        if (!isSchemaMismatchPrismaError(err)) console.warn('[novels] record view', err.message)
      }
    }
  }

  const { scenes, variables, ...novel } = row
  const primaryContentType = inferPrimaryContentTypeFromSceneTypes(sceneTypes)
  res.json(
    ApiResponse.success({
      novel: {
        ...toNovelCard(novel, Number(avg._avg.score ?? 0), engagement, {
          primaryContentType,
          effectiveReadingStructure,
        }),
        readingStructure: effectiveReadingStructure,
        userRating: userNovelRating,
        ratingsCount:
          effectiveReadingStructure === 'continuous'
            ? Number(avg._count?.score ?? 0)
            : undefined,
        isFavourited,
        userReaction,
        isFollowingAuthor,
      },
      scenes: scenes
        .filter((scene) => (scene.sceneType ?? '').toLowerCase() !== 'cover')
        .map((scene) => {
        const serialized = serializeScene(scene)
        if (effectiveReadingStructure !== 'anthology') return serialized
        const agg = sceneRatingAggMap.get(scene.id.toString())
        return {
          ...serialized,
          avgRating: agg?.avgRating ?? 0,
          ratingsCount: agg?.ratingsCount ?? 0,
          userRating: userSceneRatingsMap.get(scene.id.toString()) ?? null,
        }
      }),
      variables: (variables ?? []).map(serializeVariable),
    }),
  )
})

const recordView = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const novelId = parseBigIntId(req.params.id, 'novel id')
  const row = await prisma.visualNovel.findUnique({
    where: { id: novelId },
    select: { id: true, status: true, authorId: true },
  })
  if (!row || row.status !== 'published') {
    throw httpError('Visual novel not found', 404)
  }
  const viewerKey = resolveViewerKey(req)
  if (!viewerKey) {
    return res.status(400).json(ApiResponse.error('viewer key required'))
  }
  const result = await recordNovelView(prisma, novelId, {
    userId: req.user?.id ?? null,
    viewerKey,
    skipIfAuthorId: row.authorId,
  })
  const views = await getNovelViewCountMap(prisma, [novelId])
  res.json(
    ApiResponse.success({
      ...result,
      viewCount: views.get(novelId.toString()) ?? 0,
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
      variables: { orderBy: { name: 'asc' } },
    },
  })
  if (!row) {
    throw httpError('Visual novel not found', 404)
  }
  const { scenes, variables, ...novel } = row
  res.json(
    ApiResponse.success({
      novel: serializeVisualNovel(novel),
      scenes: scenes.map(serializeScene),
      variables: (variables ?? []).map(serializeVariable),
    }),
  )
})

const create = asyncHandler(async (req, res) => {
  const b = req.validated ?? req.body ?? {}
  const title = String(b.title ?? '').trim().slice(0, LIMITS.MAX_TITLE_LENGTH)
  if (!title) {
    throw httpError('title is required', 400)
  }

  const prisma = getPrisma()

  const novelCount = await prisma.visualNovel.count({
    where: { authorId: req.user.id },
  })
  if (novelCount >= LIMITS.MAX_NOVELS_FREE_USER) {
    throw httpError(
      `Limite de ${LIMITS.MAX_NOVELS_FREE_USER} projetos atingido.`,
      422,
    )
  }

  await assertUniqueTitleForAuthor(prisma, req.user.id, title)

  const row = await prisma.visualNovel.create({
    data: {
      title,
      description:
        typeof b.description === 'string'
          ? b.description.slice(0, LIMITS.MAX_SYNOPSIS_LENGTH)
          : undefined,
      genre: typeof b.genre === 'string' ? b.genre.slice(0, 50) : undefined,
      authorId: req.user.id,
      orientation:
        typeof b.orientation === 'string'
          ? b.orientation.slice(0, 20)
          : 'vertical',
      status: 'draft',
      ageRating:
        typeof b.ageRating === 'string'
          ? String(b.ageRating).slice(0, 30)
          : undefined,
    },
  })

  res.status(201).json(ApiResponse.success({ novel: serializeVisualNovel(row) }))
})

const publish = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const userId = req.user.id
  const b = req.body ?? {}

  const title = typeof b.title === 'string' ? b.title.trim().slice(0, 200) : ''
  const description = typeof b.description === 'string' ? b.description.trim() : ''
  const genre = typeof b.genre === 'string' ? b.genre.trim().slice(0, 50) : null
  const tags = Array.isArray(b.tags) ? b.tags.slice(0, 10).map((x) => String(x)) : []
  const ageRating = normalizeAgeRating(b.ageRating)
  const language = typeof b.language === 'string' ? b.language : 'pt-PT'
  const requestedStatus = b.status === 'draft' ? 'draft' : 'published'
  const autoApprovePublish = resolveAutoApprovePublish()
  const publishTargetStatus =
    requestedStatus === 'published'
      ? autoApprovePublish
        ? 'published'
        : 'pending_review'
      : 'draft'
  const visibility = b.visibility === 'private' ? 'private' : 'public'
  const requestedReadingStructure = normalizeReadingStructure(b.readingStructure)
  const thumbnail = normalizePublishThumbnail(b.thumbnail)
  const projectId = typeof b.projectId === 'string' ? b.projectId.trim() : null
  const publishMode = b.publishMode === 'single' ? 'single' : 'full'
  const slideIds = Array.isArray(b.slideIds) ? b.slideIds.map((x) => String(x)) : []

  if (!title) {
    throw httpError('title is required', 400)
  }

  const tagsJson = encodeTagsJson(tags)

  let novel = null
  if (b.novelId != null && b.novelId !== '') {
    const novelId = parseBigIntId(String(b.novelId), 'novelId')
    novel = await prisma.visualNovel.findFirst({
      where: { id: novelId, authorId: userId },
    })
  }
  if (!novel && projectId) {
    novel = await prisma.visualNovel.findFirst({
      where: { authorId: userId, localProjectId: projectId },
    })
  }
  if (!novel) {
    novel = await prisma.visualNovel.findFirst({
      where: { authorId: userId, title },
    })
  }

  let publishScenes = novel
    ? await prisma.scene.findMany({
        where: { vnId: novel.id },
        orderBy: { orderNumber: 'asc' },
      })
    : []

  const readingStructure = resolveReadingStructureForPublish(
    publishMode,
    requestedReadingStructure,
    publishScenes,
  )

  const metadataPayload = {
    title,
    description: description || null,
    genre,
    localProjectId: projectId || novel?.localProjectId || null,
    tagsJson,
    ageRating,
    language,
    visibility,
    readingStructure,
  }
  if (thumbnail) {
    metadataPayload.coverImageUrl = thumbnail
  }

  if (!novel) {
    await assertUniqueTitleForAuthor(prisma, userId, title)
    novel = await prisma.visualNovel.create({
      data: {
        ...metadataPayload,
        status: 'draft',
        coverImageUrl: thumbnail,
        authorId: userId,
        localProjectId: projectId || null,
      },
    })
  } else {
    if (title !== novel.title) {
      await assertUniqueTitleForAuthor(prisma, userId, title, novel.id)
    }
    novel = await prisma.visualNovel.update({
      where: { id: novel.id },
      data: {
        ...metadataPayload,
        coverImageUrl: thumbnail ?? novel.coverImageUrl,
        status:
          requestedStatus === 'draft'
            ? 'draft'
            : novel.status === 'published' || novel.status === 'pending_review'
              ? novel.status
              : 'draft',
      },
    })
  }

  let moderation = null
  if (requestedStatus === 'published') {
    publishScenes = await prisma.scene.findMany({
      where: { vnId: novel.id },
      orderBy: { orderNumber: 'asc' },
    })
    if (publishMode === 'single') {
      publishScenes = publishScenes.filter((scene) => !isCoverScene(scene))
    }
    let effectiveCover = novel.coverImageUrl || thumbnail
    if (!effectiveCover) {
      for (const scene of publishScenes) {
        const sceneThumb = extractSceneThumbnailUrl(scene)
        if (sceneThumb) {
          effectiveCover = normalizePublishThumbnail(sceneThumb) || sceneThumb
          break
        }
      }
    }
    if (effectiveCover && !novel.coverImageUrl) {
      novel = await prisma.visualNovel.update({
        where: { id: novel.id },
        data: { coverImageUrl: String(effectiveCover).slice(0, 255) },
      })
    }
    const publishErrors = validateNovelForPublish(
      { ...novel, coverImageUrl: effectiveCover || novel.coverImageUrl },
      publishScenes,
      { publishMode },
    )
    if (publishErrors.length) {
      if (novel.status !== 'draft') {
        novel = await prisma.visualNovel.update({
          where: { id: novel.id },
          data: { status: 'draft' },
        })
      }
      return res.status(422).json({
        success: false,
        errors: publishErrors,
      })
    }

    novel = await prisma.visualNovel.update({
      where: { id: novel.id },
      data: { status: publishTargetStatus, readingStructure },
    })

    if (publishMode === 'single') {
      const coverIds = (
        await prisma.scene.findMany({
          where: { vnId: novel.id, sceneType: 'cover' },
          select: { id: true },
        })
      ).map((scene) => scene.id)
      if (coverIds.length) {
        await prisma.choice.updateMany({
          where: { nextSceneId: { in: coverIds } },
          data: { nextSceneId: null },
        })
        await prisma.scene.deleteMany({
          where: { id: { in: coverIds }, vnId: novel.id },
        })
      }
    }

    const textBundle = [title, description, tags.join(' ')].join('\n')
    const ai = computeAgeRisk(textBundle, ageRating)
    if (!autoApprovePublish) {
      moderation = await prisma.moderationQueue.create({
        data: {
          vnId: novel.id,
          type: 'age_review',
          aiResult: JSON.stringify(ai),
          aiConfidence: ai.confidence,
          status: 'pending',
        },
      })
    }
  }

  res.json(
    ApiResponse.success({
      novel: {
        id: novel.id.toString(),
        title: novel.title,
        status: novel.status,
      },
      post: null,
      moderation: moderation ? { id: moderation.id.toString(), status: moderation.status } : null,
      publishMode,
      slideCount: slideIds.length,
      metadata: {
        projectId,
        tags,
        ageRating,
        language,
        visibility,
        localProjectId: novel.localProjectId ?? projectId,
      },
    }),
  )
})

const update = asyncHandler(async (req, res) => {
  const id = req.resourceId ?? parseBigIntId(req.params.id, 'novel id')
  const prisma = getPrisma()

  const existing = await prisma.visualNovel.findFirst({
    where: { id, authorId: req.user.id },
  })
  if (!existing) {
    throw httpError('Visual novel not found', 404)
  }

  const b = req.validated ?? req.body ?? {}
  const data = {}

  if (b.title !== undefined) {
    const t = String(b.title).trim().slice(0, LIMITS.MAX_TITLE_LENGTH)
    if (!t) throw httpError('title cannot be empty', 400)
    if (t !== existing.title) {
      await assertUniqueTitleForAuthor(prisma, req.user.id, t, id)
    }
    data.title = t
  }
  const synopsis = b.synopsis ?? b.description
  if (synopsis !== undefined) {
    data.description =
      synopsis === null ? null : String(synopsis).slice(0, LIMITS.MAX_SYNOPSIS_LENGTH)
  }
  const cover = b.coverUrl ?? b.coverImageUrl
  if (cover !== undefined) {
    data.coverImageUrl =
      cover === null ? null : String(cover).slice(0, 255)
  }
  if (b.genre !== undefined) {
    data.genre = b.genre === null ? null : String(b.genre).slice(0, 50)
  }
  if (b.orientation !== undefined) {
    data.orientation = String(b.orientation).slice(0, 20)
  }
  if (b.tags !== undefined) {
    if (b.tags === null) {
      data.tagsJson = null
    } else if (Array.isArray(b.tags)) {
      data.tagsJson = encodeTagsJson(b.tags)
    } else {
      throw httpError('tags must be an array', 400)
    }
  }
  if (b.ageRating !== undefined) {
    data.ageRating =
      b.ageRating === null ? null : String(b.ageRating).trim().slice(0, 30)
  }
  if (b.language !== undefined) {
    data.language =
      b.language === null ? null : String(b.language).trim().slice(0, 20)
  }
  if (b.visibility !== undefined) {
    const v = String(b.visibility ?? '').trim().toLowerCase()
    if (b.visibility === null || b.visibility === '') {
      data.visibility = null
    } else if (v === 'private' || v === 'public') {
      data.visibility = v
    } else {
      throw httpError('Invalid visibility', 400)
    }
  }
  if (b.localProjectId !== undefined) {
    data.localProjectId =
      b.localProjectId === null || b.localProjectId === ''
        ? null
        : String(b.localProjectId).trim().slice(0, 64)
  }
  if (b.readingStructure !== undefined) {
    if (b.readingStructure === null || b.readingStructure === '') {
      data.readingStructure = 'continuous'
    } else {
      data.readingStructure = normalizeReadingStructure(b.readingStructure)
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
  const id = req.resourceId ?? parseBigIntId(req.params.id, 'novel id')
  const prisma = getPrisma()

  const existing = await prisma.visualNovel.findFirst({
    where: { id, authorId: req.user.id },
    select: { id: true },
  })
  if (!existing) {
    throw httpError('Visual novel not found', 404)
  }

  await deleteVisualNovelById(prisma, id)
  res.json(ApiResponse.success({ deleted: true, id: id.toString() }))
})

module.exports = {
  getNovels,
  getSuggestions,
  getMyNovels,
  getMyActivity,
  getNovel,
  recordView,
  list,
  getById,
  create,
  createNovel: create,
  publish,
  publishNovel: publish,
  publishCheck,
  update,
  updateNovel: update,
  remove,
  deleteNovel: remove,
}
