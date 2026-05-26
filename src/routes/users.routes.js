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
        OR: [
          { username: { contains: q } },
          { email: { contains: q } },
        ],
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
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const b = req.body ?? {}
    const data = {}
    if (b.bio !== undefined) {
      data.bio = b.bio === null ? null : String(b.bio)
    }
    if (b.avatarUrl !== undefined) {
      data.avatarUrl =
        b.avatarUrl === null ? null : String(b.avatarUrl).trim().slice(0, 255)
    }
    const select = {
      id: true,
      username: true,
      email: true,
      bio: true,
      avatarUrl: true,
      role: { select: { name: true } },
      originalityScore: true,
      isVerified: true,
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
        bio: true,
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
        bio: user.bio,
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
        bio: true,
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
    return res.json(
      ApiResponse.success({
        id: user.id,
        username: user.username,
        avatarUrl: user.avatarUrl,
        bio: user.bio,
        originalityScore: user.originalityScore,
        createdAt: user.createdAt,
        role: user.role,
        novelCount: user._count.novels,
        followersCount: user._count.followers,
        followingCount: user._count.following,
        isFollowing,
      }),
    )
  }),
)

router.post(
  '/:id/follow',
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
