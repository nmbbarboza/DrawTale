'use strict'

const express = require('express')
const router = express.Router()
const { getPrisma } = require('../lib/prisma')
const { authMiddleware } = require('../middlewares/auth.middleware')
const { requireAdmin } = require('../middlewares/role.middleware')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { httpError } = require('../utils/httpError')

function parsePositiveInt(input, fallback) {
  const value = Number.parseInt(String(input ?? ''), 10)
  if (!Number.isFinite(value) || value < 1) return fallback
  return value
}

function parseUserId(param) {
  const id = Number.parseInt(String(param), 10)
  if (!Number.isFinite(id) || id < 1) throw httpError('Invalid user id', 400)
  return id
}

function parseNovelId(param) {
  try {
    return BigInt(param)
  } catch {
    throw httpError('Invalid novel id', 400)
  }
}

function toNumber(value) {
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'string' && value.trim()) return Number(value)
  return 0
}

function toDayKey(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return String(value).slice(0, 10)
}

router.use(authMiddleware, requireAdmin)

router.get(
  '/stats',
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma()
    const [totalUsers, publishedNovels, openReports, userScore] = await Promise.all([
      prisma.user.count(),
      prisma.visualNovel.count({ where: { status: 'published' } }),
      prisma.report.count({ where: { status: 'open' } }),
      prisma.user.aggregate({ _avg: { originalityScore: true } }),
    ])
    res.json(
      ApiResponse.success({
        totalUsers,
        publishedNovels,
        openReports,
        averageScore: Number(userScore._avg.originalityScore ?? 0),
      }),
    )
  }),
)

router.get(
  '/users',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const page = parsePositiveInt(req.query.page, 1)
    const limit = Math.min(parsePositiveInt(req.query.limit, 20), 100)
    const skip = (page - 1) * limit
    const role = typeof req.query.role === 'string' ? req.query.role.trim().toLowerCase() : ''
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : ''

    const where = {}
    if (role) where.role = { is: { name: role } }
    if (search) {
      where.OR = [
        { username: { contains: search } },
        { email: { contains: search } },
      ]
    }

    const rows = await prisma.user.findMany({
      where,
      select: {
        id: true,
        username: true,
        email: true,
        avatarUrl: true,
        bio: true,
        roleId: true,
        role: { select: { id: true, name: true } },
        isVerified: true,
        originalityScore: true,
        createdAt: true,
        _count: { select: { novels: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take: limit + 1,
    })

    const hasNextPage = rows.length > limit
    const items = (hasNextPage ? rows.slice(0, limit) : rows).map((u) => ({
      id: u.id,
      username: u.username,
      email: u.email,
      avatarUrl: u.avatarUrl,
      bio: u.bio,
      roleId: u.roleId,
      role: u.role,
      isVerified: u.isVerified,
      originalityScore: u.originalityScore,
      novelCount: u._count.novels,
      createdAt: u.createdAt,
    }))

    res.json(
      ApiResponse.success({
        items,
        pageInfo: {
          page,
          hasNextPage,
          nextPage: hasNextPage ? page + 1 : null,
        },
      }),
    )
  }),
)

router.patch(
  '/users/:id/role',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const userId = parseUserId(req.params.id)
    if (userId === req.user.id) throw httpError('Cannot change your own role', 400)

    const requestedRole = typeof req.body?.role === 'string' ? req.body.role.trim().toLowerCase() : ''
    const requestedRoleIdRaw = req.body?.roleId
    const requestedRoleId =
      requestedRoleIdRaw == null || requestedRoleIdRaw === ''
        ? null
        : Number.parseInt(String(requestedRoleIdRaw), 10)

    if (!requestedRole && !Number.isFinite(requestedRoleId)) {
      throw httpError('role or roleId is required', 400)
    }

    const role = requestedRole
      ? await prisma.role.findFirst({
          where: { name: requestedRole },
          select: { id: true, name: true },
        })
      : await prisma.role.findUnique({
          where: { id: requestedRoleId },
          select: { id: true, name: true },
        })

    if (!role) throw httpError('Role not found', 404)

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { roleId: role.id },
      select: {
        id: true,
        username: true,
        roleId: true,
        role: { select: { id: true, name: true } },
      },
    })

    res.json(ApiResponse.success({ user: updated }))
  }),
)

router.delete(
  '/users/:id',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const userId = parseUserId(req.params.id)
    if (userId === req.user.id) throw httpError('Cannot ban yourself', 400)

    const existing = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    })
    if (!existing) throw httpError('User not found', 404)

    await prisma.user.update({
      where: { id: userId },
      data: {
        isVerified: false,
        verificationCode: null,
        verificationExpires: null,
        mobileActivatedAt: null,
      },
    })

    res.json(ApiResponse.success({ banned: true, userId }))
  }),
)

router.get(
  '/activity',
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma()
    const [rawRegistrations, rawPublications] = await Promise.all([
      prisma.$queryRaw`
        SELECT
          CONVERT(varchar(10), CAST(created_at AS date), 23) AS day,
          COUNT(1) AS total
        FROM dbo.users
        WHERE created_at >= DATEADD(day, -29, CAST(SYSUTCDATETIME() AS date))
        GROUP BY CAST(created_at AS date)
      `,
      prisma.$queryRaw`
        SELECT
          CONVERT(varchar(10), CAST(created_at AS date), 23) AS day,
          COUNT(1) AS total
        FROM dbo.visual_novels
        WHERE status = 'published'
          AND created_at >= DATEADD(day, -29, CAST(SYSUTCDATETIME() AS date))
        GROUP BY CAST(created_at AS date)
      `,
    ])

    const registrationByDay = new Map(
      rawRegistrations.map((r) => [toDayKey(r.day), toNumber(r.total)]),
    )
    const publicationsByDay = new Map(
      rawPublications.map((r) => [toDayKey(r.day), toNumber(r.total)]),
    )

    const start = new Date()
    start.setUTCHours(0, 0, 0, 0)
    start.setUTCDate(start.getUTCDate() - 29)

    const days = []
    for (let i = 0; i < 30; i += 1) {
      const current = new Date(start)
      current.setUTCDate(start.getUTCDate() + i)
      const day = current.toISOString().slice(0, 10)
      days.push({
        day,
        registrations: registrationByDay.get(day) ?? 0,
        publications: publicationsByDay.get(day) ?? 0,
      })
    }

    res.json(ApiResponse.success({ items: days }))
  }),
)

router.get(
  '/featured',
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma()
    const rows = await prisma.visualNovel.findMany({
      where: { featured: true },
      select: {
        id: true,
        title: true,
        coverImageUrl: true,
        featured: true,
        featuredOrder: true,
        updatedAt: true,
        author: { select: { id: true, username: true } },
      },
      orderBy: [{ updatedAt: 'desc' }],
      take: 200,
    })

    const items = rows
      .slice()
      .sort((a, b) => {
        const ao = a.featuredOrder ?? Number.MAX_SAFE_INTEGER
        const bo = b.featuredOrder ?? Number.MAX_SAFE_INTEGER
        if (ao !== bo) return ao - bo
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      })
      .map((row) => ({
        id: row.id.toString(),
        title: row.title,
        coverImageUrl: row.coverImageUrl ?? null,
        featuredOrder: row.featuredOrder ?? null,
        author: row.author
          ? {
              id: row.author.id,
              username: row.author.username,
            }
          : null,
        updatedAt: row.updatedAt,
      }))

    res.json(ApiResponse.success({ items }))
  }),
)

router.patch(
  '/featured',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const list = req.body?.novelIds
    if (!Array.isArray(list)) throw httpError('novelIds must be an array', 400)

    const novelIds = list.map((id) => parseNovelId(String(id)))
    const unique = new Set(novelIds.map((id) => id.toString()))
    if (unique.size !== novelIds.length) throw httpError('Duplicate novel id', 400)

    const existing = novelIds.length
      ? await prisma.visualNovel.findMany({
          where: { id: { in: novelIds } },
          select: { id: true },
        })
      : []
    if (existing.length !== novelIds.length) throw httpError('One or more novels not found', 404)

    await prisma.$transaction([
      prisma.visualNovel.updateMany({
        where: { featured: true },
        data: { featured: false, featuredOrder: null },
      }),
      ...novelIds.map((id, index) =>
        prisma.visualNovel.update({
          where: { id },
          data: { featured: true, featuredOrder: index + 1 },
        }),
      ),
    ])

    res.json(ApiResponse.success({ updated: novelIds.length }))
  }),
)

router.get(
  '/moderation-logs',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    const page = parsePositiveInt(req.query.page, 1)
    const limit = Math.min(parsePositiveInt(req.query.limit, 20), 100)
    const skip = (page - 1) * limit
    const status = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : ''
    const where = status ? { status } : {}

    const rows = await prisma.moderationQueue.findMany({
      where,
      include: {
        moderator: { select: { id: true, username: true } },
        vn: { select: { id: true, title: true, authorId: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take: limit + 1,
    })

    const hasNextPage = rows.length > limit
    const items = (hasNextPage ? rows.slice(0, limit) : rows).map((row) => ({
      id: row.id.toString(),
      type: row.type,
      status: row.status,
      createdAt: row.createdAt,
      moderator: row.moderator
        ? {
            id: row.moderator.id,
            username: row.moderator.username,
          }
        : null,
      novel: row.vn
        ? {
            id: row.vn.id.toString(),
            title: row.vn.title,
            authorId: row.vn.authorId,
          }
        : null,
      aiResult: row.aiResult ? JSON.parse(row.aiResult) : null,
      aiConfidence: row.aiConfidence != null ? Number(row.aiConfidence) : null,
    }))

    res.json(
      ApiResponse.success({
        items,
        pageInfo: {
          page,
          hasNextPage,
          nextPage: hasNextPage ? page + 1 : null,
        },
      }),
    )
  }),
)

module.exports = router
