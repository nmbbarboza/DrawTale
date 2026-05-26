'use strict'

const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { httpError } = require('../utils/httpError')
const { serializeNotification } = require('../lib/notifications')

function parseNotificationId(param) {
  try {
    return BigInt(param)
  } catch {
    throw httpError('ID de notificação inválido', 400)
  }
}

const listMine = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const userId = req.user.id
  const limit = Math.min(Number(req.query.limit ?? 30), 50)
  const unreadOnly = String(req.query.unreadOnly ?? '').toLowerCase() === 'true'

  const rows = await prisma.notification.findMany({
    where: {
      userId,
      ...(unreadOnly ? { readAt: null } : {}),
    },
    include: {
      actor: { select: { id: true, username: true, avatarUrl: true } },
      novel: { select: { title: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
  })

  res.json(
    ApiResponse.success({
      items: rows.map(serializeNotification),
    }),
  )
})

const unreadCount = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const count = await prisma.notification.count({
    where: { userId: req.user.id, readAt: null },
  })
  res.json(ApiResponse.success({ count }))
})

const markRead = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const id = parseNotificationId(req.params.id)
  const row = await prisma.notification.findFirst({
    where: { id, userId: req.user.id },
  })
  if (!row) throw httpError('Notificação não encontrada', 404)
  if (!row.readAt) {
    await prisma.notification.update({
      where: { id },
      data: { readAt: new Date() },
    })
  }
  res.json(ApiResponse.success({ read: true }))
})

const markAllRead = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const result = await prisma.notification.updateMany({
    where: { userId: req.user.id, readAt: null },
    data: { readAt: new Date() },
  })
  res.json(ApiResponse.success({ updated: result.count }))
})

module.exports = {
  listMine,
  unreadCount,
  markRead,
  markAllRead,
}
