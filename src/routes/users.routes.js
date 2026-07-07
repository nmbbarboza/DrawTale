'use strict'

const express = require('express')
const router = express.Router()
const {
  authMiddleware,
  optionalAuthMiddleware,
} = require('../middlewares/auth.middleware')
const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { httpError } = require('../utils/httpError')
const { createNotification } = require('../lib/notifications')
const { validate } = require('../middlewares/validate')
const { followRateLimit } = require('../middlewares/rateLimits')
const { UpdateProfileSchema, PresenceSchema } = require('../schemas/user.schema')
const { getFriendRelation } = require('../lib/friendships')
const {
  getNovelSceneMetaMap,
  normalizeReadingStructure,
} = require('../lib/novelSceneMeta')

router.get(
  '/',
  optionalAuthMiddleware,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const q = typeof req.query?.search === 'string' ? req.query.search.trim() : ''
    const limit = Math.min(
      50,
      Math.max(1, Number.parseInt(String(req.query?.limit ?? '10'), 10) || 10),
    )
    if (!q) return res.json(ApiResponse.success({ items: [] }))

    const users = await prisma.user.findMany({
      where: {
        username: { contains: q },
      },
      select: {
        id: true,
        username: true,
        avatarUrl: true,
        bio: true,
        _count: { select: { followers: true } },
      },
      orderBy: [{ username: 'asc' }],
      take: limit,
    })
    let followingSet = new Set()
    if (req.user?.id && users.length) {
      const ids = users.map((u) => u.id)
      const f = await prisma.userFollow.findMany({
        where: { followerId: req.user.id, followingId: { in: ids } },
        select: { followingId: true },
      })
      followingSet = new Set(f.map((x) => x.followingId))
    }
    return res.json(
      ApiResponse.success({
        items: users.map((u) => ({
          id: u.id,
          username: u.username,
          avatarUrl: u.avatarUrl,
          bio: u.bio,
          followersCount: u._count.followers,
          isFollowing: followingSet.has(u.id),
        })),
      }),
    )
  }),
)

router.patch(
  '/me',
  authMiddleware,
  validate(UpdateProfileSchema),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const b = req.validated ?? {}
    const data = {}
    if (b.bio !== undefined) {
      data.bio = b.bio === null ? null : String(b.bio)
    }
    if (b.avatarUrl !== undefined) {
      data.avatarUrl =
        b.avatarUrl === null ? null : String(b.avatarUrl).trim().slice(0, 255)
    }
    if (b.bannerUrl !== undefined) {
      data.bannerUrl =
        b.bannerUrl === null ? null : String(b.bannerUrl).trim().slice(0, 255)
    }
    const select = {
      id: true,
      username: true,
      email: true,
      bio: true,
      avatarUrl: true,
      bannerUrl: true,
      presenceStatus: true,
      lastSeenAt: true,
      role: { select: { name: true } },
      originalityScore: true,
      isVerified: true,
      createdAt: true,
    }
    let updated
    if (Object.keys(data).length === 0) {
      updated = await prisma.user.findUnique({
        where: { id: req.user.id },
        select,
      })
    } else {
      updated = await prisma.user.update({
        where: { id: req.user.id },
        data,
        select,
      })
    }
    return res.json(ApiResponse.success({ user: updated }))
  }),
)

router.patch(
  '/me/presence',
  authMiddleware,
  validate(PresenceSchema),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const status = req.validated.status
    const updated = await prisma.user.update({
      where: { id: req.user.id },
      data: {
        presenceStatus: status,
        lastSeenAt: new Date(),
      },
      select: {
        presenceStatus: true,
        lastSeenAt: true,
      },
    })
    return res.json(ApiResponse.success(updated))
  }),
)

router.patch(
  '/me/presence/heartbeat',
  authMiddleware,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const updated = await prisma.user.update({
      where: { id: req.user.id },
      data: { lastSeenAt: new Date() },
      select: {
        presenceStatus: true,
        lastSeenAt: true,
      },
    })
    return res.json(ApiResponse.success(updated))
  }),
)

router.get(
  '/me',
  authMiddleware,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        username: true,
        email: true,
        avatarUrl: true,
        bannerUrl: true,
        bio: true,
        presenceStatus: true,
        lastSeenAt: true,
        originalityScore: true,
        isVerified: true,
        createdAt: true,
        role: { select: { name: true } },
        _count: { select: { novels: true, followers: true, following: true } },
      },
    })
    if (!user) {
      return res.status(404).json(ApiResponse.error('Utilizador não encontrado'))
    }
    return res.json(
      ApiResponse.success({
        id: user.id,
        username: user.username,
        email: user.email,
        avatarUrl: user.avatarUrl,
        bannerUrl: user.bannerUrl ?? null,
        bio: user.bio,
        presenceStatus: user.presenceStatus ?? 'offline',
        lastSeenAt: user.lastSeenAt ?? null,
        originalityScore: user.originalityScore,
        isVerified: user.isVerified,
        createdAt: user.createdAt,
        role: user.role,
        novelCount: user._count.novels,
        followersCount: user._count.followers,
        followingCount: user._count.following,
      }),
    )
  }),
)

// ── Profile (typed for Android ProfileScreen) ──────────────────────────────

router.get(
  '/me/profile',
  authMiddleware,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        username: true,
        email: true,
        avatarUrl: true,
        bannerUrl: true,
        bio: true,
        presenceStatus: true,
        lastSeenAt: true,
        createdAt: true,
        _count: {
          select: {
            novels: true,
            followers: true,
            following: true,
          },
        },
      },
    })
    if (!user) {
      return res.status(404).json(ApiResponse.error('Utilizador não encontrado'))
    }
    return res.json(
      ApiResponse.success({
        id: user.id,
        username: user.username,
        email: user.email,
        avatarUrl: user.avatarUrl,
        bannerUrl: user.bannerUrl ?? null,
        bio: user.bio,
        presenceStatus: user.presenceStatus ?? 'offline',
        lastSeenAt: user.lastSeenAt ?? null,
        createdAt: user.createdAt?.toISOString?.() ?? user.createdAt,
        _count: {
          ...user._count,
          likes: 0,
        },
      }),
    )
  }),
)

router.get(
  '/:username/profile',
  optionalAuthMiddleware,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const viewer = req.user ?? null
    const username = String(req.params.username ?? '').trim()

    const user = await prisma.user.findFirst({
      where: { username },
      select: {
        id: true,
        username: true,
        bio: true,
        avatarUrl: true,
        bannerUrl: true,
        bio: true,
        presenceStatus: true,
        lastSeenAt: true,
        createdAt: true,
        _count: {
          select: {
            novels: true,
            followers: true,
            following: true,
          },
        },
      },
    })

    if (!user) return res.status(404).json(ApiResponse.error('User not found'))

    const isFollowing = viewer?.id
      ? Boolean(
          await prisma.userFollow.findUnique({
            where: {
              followerId_followingId: {
                followerId: viewer.id,
                followingId: user.id,
              },
            },
            select: { id: true },
          }),
        )
      : false

    const friendRelation =
      viewer?.id && viewer.id !== user.id
        ? await getFriendRelation(prisma, viewer.id, user.id)
        : null

    return res.json(
      ApiResponse.success({
        id: user.id,
        username: user.username,
        avatarUrl: user.avatarUrl,
        bannerUrl: user.bannerUrl ?? null,
        bio: user.bio,
        presenceStatus: user.presenceStatus ?? 'offline',
        lastSeenAt: user.lastSeenAt ?? null,
        createdAt: user.createdAt?.toISOString?.() ?? user.createdAt,
        _count: {
          ...user._count,
          likes: 0,
        },
        isFollowing,
        friendRelation,
      }),
    )
  }),
)

router.get(
  '/:username/novels',
  optionalAuthMiddleware,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const username = String(req.params.username ?? '').trim()

    const user = await prisma.user.findFirst({
      where: { username },
      select: { id: true, username: true, avatarUrl: true },
    })
    if (!user) return res.status(404).json(ApiResponse.error('Not found'))

    const novels = await prisma.visualNovel.findMany({
      where: { authorId: user.id, status: 'published' },
      select: {
        id: true,
        title: true,
        coverImageUrl: true,
        status: true,
        genre: true,
        readingStructure: true,
        updatedAt: true,
        _count: {
          select: { views: true, comments: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: 20,
    })

    const novelIds = novels.map((n) => n.id)
    const sceneMeta = await getNovelSceneMetaMap(prisma, novelIds)
    const likes = new Map()
    const dislikes = new Map()
    if (novelIds.length) {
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
      } catch (err) {
        if (err?.code !== 'P2021' && err?.code !== 'P2022') throw err
      }
    }

    return res.json(
      ApiResponse.success(
        novels.map((n) => {
          const id = n.id.toString()
          const meta = sceneMeta.get(id)
          return {
            id: Number(n.id),
            title: n.title,
            thumbnailUrl: n.coverImageUrl,
            status: n.status,
            genre: n.genre,
            primaryContentType: meta?.primaryContentType ?? null,
            readingStructure: normalizeReadingStructure(n.readingStructure),
            updatedAt: n.updatedAt?.toISOString?.() ?? n.updatedAt,
            author: {
              id: user.id,
              username: user.username,
              avatarUrl: user.avatarUrl ?? null,
            },
            _count: {
              views: n._count.views,
              likes: likes.get(id) ?? 0,
              dislikes: dislikes.get(id) ?? 0,
              comments: n._count.comments,
            },
          }
        }),
      ),
    )
  }),
)

router.post(
  '/:username/follow',
  followRateLimit,
  authMiddleware,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const viewer = req.user
    const username = String(req.params.username ?? '').trim()

    const target = await prisma.user.findFirst({
      where: { username },
      select: { id: true },
    })
    if (!target) return res.status(404).json(ApiResponse.error('Not found'))
    if (target.id === viewer.id) {
      return res.status(400).json(ApiResponse.error('Cannot follow yourself'))
    }

    const where = {
      followerId_followingId: {
        followerId: viewer.id,
        followingId: target.id,
      },
    }
    const existing = await prisma.userFollow.findUnique({ where })

    if (existing) {
      await prisma.userFollow.delete({ where })
      return res.json(ApiResponse.success({ isFollowing: false }))
    }

    await prisma.userFollow.create({
      data: { followerId: viewer.id, followingId: target.id },
    })
    void createNotification(prisma, {
      userId: target.id,
      actorId: viewer.id,
      type: 'follow',
      message: `${viewer.username} começou a seguir-te`,
      referenceId: `follow:u:${viewer.id}`,
    }).catch(() => {})

    return res.json(ApiResponse.success({ isFollowing: true }))
  }),
)

router.get(
  '/:username',
  optionalAuthMiddleware,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const user = await prisma.user.findUnique({
      where: { username: req.params.username },
      select: {
        id: true,
        username: true,
        avatarUrl: true,
        bannerUrl: true,
        bio: true,
        presenceStatus: true,
        lastSeenAt: true,
        originalityScore: true,
        createdAt: true,
        role: { select: { name: true } },
        _count: { select: { novels: true, followers: true, following: true } },
      },
    })
    if (!user) {
      return res
        .status(404)
        .json(ApiResponse.error('Utilizador não encontrado'))
    }
    const isFollowing = req.user?.id
      ? Boolean(
          await prisma.userFollow.findUnique({
            where: {
              followerId_followingId: {
                followerId: req.user.id,
                followingId: user.id,
              },
            },
            select: { id: true },
          }),
        )
      : false
    const friendRelation =
      req.user?.id && req.user.id !== user.id
        ? await getFriendRelation(prisma, req.user.id, user.id)
        : null
    return res.json(
      ApiResponse.success({
        id: user.id,
        username: user.username,
        avatarUrl: user.avatarUrl,
        bannerUrl: user.bannerUrl ?? null,
        bio: user.bio,
        presenceStatus: user.presenceStatus ?? 'offline',
        lastSeenAt: user.lastSeenAt ?? null,
        originalityScore: user.originalityScore,
        createdAt: user.createdAt,
        role: user.role,
        novelCount: user._count.novels,
        followersCount: user._count.followers,
        followingCount: user._count.following,
        isFollowing,
        friendRelation,
      }),
    )
  }),
)

router.post(
  '/:id/follow',
  followRateLimit,
  authMiddleware,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const targetId = Number.parseInt(String(req.params.id), 10)
    if (!Number.isFinite(targetId)) throw httpError('Invalid user id', 400)
    if (targetId === req.user.id) throw httpError('Cannot follow yourself', 400)
    const target = await prisma.user.findUnique({
      where: { id: targetId },
      select: { id: true },
    })
    if (!target) throw httpError('User not found', 404)
    const where = {
      followerId_followingId: {
        followerId: req.user.id,
        followingId: targetId,
      },
    }
    const existing = await prisma.userFollow.findUnique({ where })
    if (existing) await prisma.userFollow.delete({ where })
    else {
      await prisma.userFollow.create({
        data: { followerId: req.user.id, followingId: targetId },
      })
      void createNotification(prisma, {
        userId: targetId,
        actorId: req.user.id,
        type: 'follow',
        message: `${req.user.username} começou a seguir-te`,
        referenceId: `follow:u:${req.user.id}`,
      }).catch(() => {})
    }
    return res.json(ApiResponse.success({ following: !existing }))
  }),
)

module.exports = router
