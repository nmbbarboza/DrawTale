'use strict'

const express = require('express')
const router = express.Router()
const { authMiddleware } = require('../middlewares/auth.middleware')
const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')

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
    const select = {
      id: true,
      username: true,
      bio: true,
      avatarUrl: true,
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
  '/:username',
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
        _count: { select: { novels: true } },
      },
    })
    if (!user) {
      return res
        .status(404)
        .json(ApiResponse.error('Utilizador não encontrado'))
    }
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
      }),
    )
  }),
)

module.exports = router
