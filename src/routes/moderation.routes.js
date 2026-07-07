'use strict'

const express = require('express')
const router = express.Router()
const { authMiddleware } = require('../middlewares/auth.middleware')
const { requireModerator } = require('../middlewares/role.middleware')
const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { httpError } = require('../utils/httpError')

router.get(
  '/queue',
  authMiddleware,
  requireModerator,
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma()
    const rows = await prisma.moderationQueue.findMany({
      where: { status: 'pending' },
      include: {
        vn: { select: { id: true, title: true, ageRating: true, authorId: true } },
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
    })
    const data = rows.map((row) => ({
      id: row.id.toString(),
      type: row.type,
      status: row.status,
      aiResult: row.aiResult ? JSON.parse(row.aiResult) : null,
      aiConfidence: row.aiConfidence ? Number(row.aiConfidence) : null,
      novel: row.vn
        ? {
            id: row.vn.id.toString(),
            title: row.vn.title,
            ageRating: row.vn.ageRating,
            authorId: row.vn.authorId,
          }
        : null,
      createdAt: row.createdAt,
    }))
    res.json(ApiResponse.success({ items: data }))
  }),
)

router.post(
  '/queue/:id/approve',
  authMiddleware,
  requireModerator,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    let queueId
    try {
      queueId = BigInt(req.params.id)
    } catch {
      throw httpError('Invalid moderation queue id', 400)
    }
    const entry = await prisma.moderationQueue.findUnique({ where: { id: queueId } })
    if (!entry) throw httpError('Moderation entry not found', 404)
    if (!entry.vnId) throw httpError('Moderation entry has no novel attached', 400)

    const novel = await prisma.visualNovel.update({
      where: { id: entry.vnId },
      data: { status: 'published' },
    })
    const existingPost = await prisma.editorialPost.findFirst({
      where: { novelId: novel.id, authorId: novel.authorId },
    })
    const postData = {
      title: novel.title,
      excerpt: novel.description || null,
      coverImageUrl: novel.coverImageUrl || null,
      postType: 'GRAPHIC_NOVEL',
      status: 'published',
      authorId: novel.authorId,
      novelId: novel.id,
    }
    const post = existingPost
      ? await prisma.editorialPost.update({ where: { id: existingPost.id }, data: postData })
      : await prisma.editorialPost.create({ data: postData })

    await prisma.moderationQueue.update({
      where: { id: queueId },
      data: { status: 'approved', moderatorId: req.user.id },
    })
    res.json(ApiResponse.success({ approved: true, novelId: novel.id.toString(), postId: post.id.toString() }))
  }),
)

router.post(
  '/queue/:id/reject',
  authMiddleware,
  requireModerator,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma()
    let queueId
    try {
      queueId = BigInt(req.params.id)
    } catch {
      throw httpError('Invalid moderation queue id', 400)
    }
    const entry = await prisma.moderationQueue.findUnique({ where: { id: queueId } })
    if (!entry) throw httpError('Moderation entry not found', 404)
    if (entry.vnId) {
      await prisma.visualNovel.update({
        where: { id: entry.vnId },
        data: { status: 'draft' },
      })
    }
    await prisma.moderationQueue.update({
      where: { id: queueId },
      data: { status: 'rejected', moderatorId: req.user.id },
    })
    res.json(ApiResponse.success({ rejected: true }))
  }),
)

router.get('/reports', authMiddleware, requireModerator, (_req, res) => {
  res.json(ApiResponse.success({ items: [] }))
})

module.exports = router
