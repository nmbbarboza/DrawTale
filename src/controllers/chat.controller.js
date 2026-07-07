'use strict'

const crypto = require('node:crypto')
const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { httpError } = require('../utils/httpError')
const { orderedUserPair, areFriends } = require('../lib/friendships')
const { createNotification } = require('../lib/notifications')

/**
 * @param {import('@prisma/client').PrismaClient | import('@prisma/client').Prisma.TransactionClient} prisma
 * @param {number} userId
 * @param {number} friendId
 */
async function getOrCreateConversation(prisma, userId, friendId) {
  if (!(await areFriends(prisma, userId, friendId))) {
    throw httpError('Só podes conversar com amigos', 403)
  }
  const { userAId, userBId } = orderedUserPair(userId, friendId)
  let conv = await prisma.directConversation.findUnique({
    where: { userAId_userBId: { userAId, userBId } },
  })
  if (!conv) {
    conv = await prisma.directConversation.create({
      data: {
        id: crypto.randomUUID(),
        userAId,
        userBId,
      },
    })
  }
  return conv
}

function otherUserFromConv(conv, userId) {
  return conv.userAId === userId ? conv.userBId : conv.userAId
}

const listConversations = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const userId = req.user.id
  const convs = await prisma.directConversation.findMany({
    where: {
      OR: [{ userAId: userId }, { userBId: userId }],
    },
    orderBy: { updatedAt: 'desc' },
    take: 50,
    include: {
      messages: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          id: true,
          body: true,
          senderId: true,
          readAt: true,
          createdAt: true,
        },
      },
      userA: {
        select: { id: true, username: true, avatarUrl: true, presenceStatus: true },
      },
      userB: {
        select: { id: true, username: true, avatarUrl: true, presenceStatus: true },
      },
    },
  })

  const items = convs.map((c) => {
    const peer = c.userAId === userId ? c.userB : c.userA
    const last = c.messages[0] ?? null
    return {
      id: c.id,
      peer: {
        id: peer.id,
        username: peer.username,
        avatarUrl: peer.avatarUrl ?? null,
        presenceStatus: peer.presenceStatus ?? 'offline',
      },
      lastMessage: last
        ? {
            id: last.id.toString(),
            body: last.body,
            senderId: last.senderId,
            readAt: last.readAt,
            createdAt: last.createdAt,
            isMine: last.senderId === userId,
          }
        : null,
      updatedAt: c.updatedAt,
    }
  })

  res.json(ApiResponse.success({ items }))
})

const openWithUser = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const friendId = Number.parseInt(String(req.params.userId ?? ''), 10)
  if (!Number.isFinite(friendId) || friendId < 1) {
    throw httpError('Invalid user id', 400)
  }
  const conv = await getOrCreateConversation(prisma, req.user.id, friendId)
  const peer = await prisma.user.findUnique({
    where: { id: friendId },
    select: { id: true, username: true, avatarUrl: true, presenceStatus: true },
  })
  res.json(
    ApiResponse.success({
      id: conv.id,
      peer: {
        id: peer?.id,
        username: peer?.username,
        avatarUrl: peer?.avatarUrl ?? null,
        presenceStatus: peer?.presenceStatus ?? 'offline',
      },
    }),
  )
})

const listMessages = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const convId = String(req.params.conversationId ?? '').trim()
  const conv = await prisma.directConversation.findUnique({
    where: { id: convId },
  })
  if (!conv) throw httpError('Conversa não encontrada', 404)
  if (conv.userAId !== req.user.id && conv.userBId !== req.user.id) {
    throw httpError('Forbidden', 403)
  }

  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(String(req.query?.limit ?? '50'), 10) || 50),
  )

  const messages = await prisma.directMessage.findMany({
    where: { conversationId: convId },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: {
      id: true,
      senderId: true,
      body: true,
      readAt: true,
      createdAt: true,
    },
  })

  await prisma.directMessage.updateMany({
    where: {
      conversationId: convId,
      senderId: { not: req.user.id },
      readAt: null,
    },
    data: { readAt: new Date() },
  })

  res.json(
    ApiResponse.success({
      items: messages.reverse().map((m) => ({
        id: m.id.toString(),
        senderId: m.senderId,
        body: m.body,
        readAt: m.readAt,
        createdAt: m.createdAt,
        isMine: m.senderId === req.user.id,
      })),
    }),
  )
})

const sendMessage = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const convId = String(req.params.conversationId ?? '').trim()
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : ''
  if (!body || body.length > 2000) {
    throw httpError('Mensagem inválida (máx. 2000 caracteres)', 400)
  }

  const conv = await prisma.directConversation.findUnique({
    where: { id: convId },
  })
  if (!conv) throw httpError('Conversa não encontrada', 404)
  if (conv.userAId !== req.user.id && conv.userBId !== req.user.id) {
    throw httpError('Forbidden', 403)
  }

  const recipientId = otherUserFromConv(conv, req.user.id)
  if (!(await areFriends(prisma, req.user.id, recipientId))) {
    throw httpError('Só podes conversar com amigos', 403)
  }

  const msg = await prisma.$transaction(async (tx) => {
    const created = await tx.directMessage.create({
      data: {
        conversationId: convId,
        senderId: req.user.id,
        body,
      },
    })
    await tx.directConversation.update({
      where: { id: convId },
      data: { updatedAt: new Date() },
    })
    return created
  })

  await createNotification(prisma, {
    userId: recipientId,
    type: 'direct_message',
    title: 'Nova mensagem',
    message: `@${req.user.username}: ${body.slice(0, 120)}`,
    actorId: req.user.id,
    referenceId: `dm:${convId}:${msg.id.toString()}`,
  })

  res.status(201).json(
    ApiResponse.success({
      message: {
        id: msg.id.toString(),
        senderId: msg.senderId,
        body: msg.body,
        readAt: msg.readAt,
        createdAt: msg.createdAt,
        isMine: true,
      },
    }),
  )
})

module.exports = {
  listConversations,
  openWithUser,
  listMessages,
  sendMessage,
}
