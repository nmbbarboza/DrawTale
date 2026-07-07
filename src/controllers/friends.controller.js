'use strict'

const crypto = require('node:crypto')
const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { httpError } = require('../utils/httpError')
const { createNotification } = require('../lib/notifications')
const {
  orderedUserPair,
  areFriends,
  getFriendRelation,
  ensureMutualFollow,
  listFriendIds,
} = require('../lib/friendships')

function serializeFriendUser(u, relation = 'friends') {
  return {
    id: u.id,
    username: u.username,
    avatarUrl: u.avatarUrl ?? null,
    bannerUrl: u.bannerUrl ?? null,
    bio: u.bio ?? null,
    presenceStatus: u.presenceStatus ?? 'offline',
    lastSeenAt: u.lastSeenAt ?? null,
    relation,
  }
}

const listFriends = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const userId = req.user.id
  const friendIds = await listFriendIds(prisma, userId)
  if (!friendIds.length) {
    return res.json(ApiResponse.success({ items: [] }))
  }
  const users = await prisma.user.findMany({
    where: { id: { in: friendIds } },
    select: {
      id: true,
      username: true,
      avatarUrl: true,
      bannerUrl: true,
      bio: true,
      presenceStatus: true,
      lastSeenAt: true,
    },
    orderBy: { username: 'asc' },
  })
  res.json(
    ApiResponse.success({
      items: users.map((u) => serializeFriendUser(u)),
    }),
  )
})

const listIncomingRequests = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const rows = await prisma.friendRequest.findMany({
    where: { receiverId: req.user.id, status: 'pending' },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: {
      sender: {
        select: {
          id: true,
          username: true,
          avatarUrl: true,
          bannerUrl: true,
          bio: true,
          presenceStatus: true,
          lastSeenAt: true,
        },
      },
    },
  })
  res.json(
    ApiResponse.success({
      items: rows.map((r) => ({
        id: r.id.toString(),
        createdAt: r.createdAt,
        sender: serializeFriendUser(r.sender, 'pending_in'),
      })),
    }),
  )
})

const sendRequest = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const targetId = Number.parseInt(String(req.params.userId ?? ''), 10)
  if (!Number.isFinite(targetId) || targetId < 1) {
    throw httpError('Invalid user id', 400)
  }
  if (targetId === req.user.id) {
    throw httpError('Cannot friend yourself', 400)
  }

  const target = await prisma.user.findUnique({
    where: { id: targetId },
    select: { id: true, username: true },
  })
  if (!target) throw httpError('User not found', 404)

  if (await areFriends(prisma, req.user.id, targetId)) {
    return res.json(ApiResponse.success({ status: 'friends' }))
  }

  const existing = await prisma.friendRequest.findFirst({
    where: {
      OR: [
        { senderId: req.user.id, receiverId: targetId },
        { senderId: targetId, receiverId: req.user.id },
      ],
      status: 'pending',
    },
  })
  if (existing) {
    if (existing.senderId === targetId) {
      return res.status(409).json(
        ApiResponse.error('Este utilizador já te enviou um pedido — aceita-o.'),
      )
    }
    return res.json(ApiResponse.success({ status: 'pending_out', id: existing.id.toString() }))
  }

  const row = await prisma.friendRequest.create({
    data: {
      senderId: req.user.id,
      receiverId: targetId,
      status: 'pending',
    },
  })

  await createNotification(prisma, {
    userId: targetId,
    type: 'friend_request',
    title: 'Novo pedido de amizade',
    message: `@${req.user.username} quer ser teu amigo.`,
    actorId: req.user.id,
    referenceId: `friend_req:${row.id.toString()}`,
  })

  res.status(201).json(
    ApiResponse.success({
      status: 'pending_out',
      id: row.id.toString(),
    }),
  )
})

const acceptRequest = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const requestId = BigInt(String(req.params.requestId ?? '0'))
  const row = await prisma.friendRequest.findUnique({
    where: { id: requestId },
    include: { sender: { select: { id: true, username: true } } },
  })
  if (!row || row.receiverId !== req.user.id) {
    throw httpError('Pedido não encontrado', 404)
  }
  if (row.status !== 'pending') {
    throw httpError('Pedido já respondido', 400)
  }

  const { userAId, userBId } = orderedUserPair(row.senderId, row.receiverId)

  await prisma.$transaction(async (tx) => {
    await tx.friendRequest.update({
      where: { id: row.id },
      data: { status: 'accepted' },
    })
    await tx.friendship.upsert({
      where: { userAId_userBId: { userAId, userBId } },
      create: { userAId, userBId },
      update: {},
    })
    await ensureMutualFollow(tx, row.senderId, row.receiverId)
  })

  await createNotification(prisma, {
    userId: row.senderId,
    type: 'friend_accepted',
    title: 'Pedido aceite',
    message: `@${req.user.username} aceitou o teu pedido de amizade.`,
    actorId: req.user.id,
    referenceId: `friend_ok:${userAId}:${userBId}`,
  })

  res.json(ApiResponse.success({ status: 'friends' }))
})

const declineRequest = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const requestId = BigInt(String(req.params.requestId ?? '0'))
  const row = await prisma.friendRequest.findUnique({ where: { id: requestId } })
  if (!row || row.receiverId !== req.user.id) {
    throw httpError('Pedido não encontrado', 404)
  }
  if (row.status !== 'pending') {
    throw httpError('Pedido já respondido', 400)
  }
  await prisma.friendRequest.update({
    where: { id: row.id },
    data: { status: 'declined' },
  })
  res.json(ApiResponse.success({ status: 'declined' }))
})

const removeFriend = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const otherId = Number.parseInt(String(req.params.userId ?? ''), 10)
  if (!Number.isFinite(otherId) || otherId < 1) {
    throw httpError('Invalid user id', 400)
  }
  const { userAId, userBId } = orderedUserPair(req.user.id, otherId)
  await prisma.friendship.deleteMany({
    where: { userAId, userBId },
  })
  res.json(ApiResponse.success({ removed: true }))
})

const getRelation = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const otherId = Number.parseInt(String(req.params.userId ?? ''), 10)
  if (!Number.isFinite(otherId) || otherId < 1) {
    throw httpError('Invalid user id', 400)
  }
  const relation = await getFriendRelation(prisma, req.user.id, otherId)
  let requestId = null
  if (relation === 'pending_in' || relation === 'pending_out') {
    const row = await prisma.friendRequest.findFirst({
      where:
        relation === 'pending_in'
          ? { senderId: otherId, receiverId: req.user.id, status: 'pending' }
          : { senderId: req.user.id, receiverId: otherId, status: 'pending' },
      select: { id: true },
    })
    requestId = row?.id?.toString() ?? null
  }
  res.json(ApiResponse.success({ relation, requestId }))
})

module.exports = {
  listFriends,
  listIncomingRequests,
  sendRequest,
  acceptRequest,
  declineRequest,
  removeFriend,
  getRelation,
}
