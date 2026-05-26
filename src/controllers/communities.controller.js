'use strict'

const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { httpError } = require('../utils/httpError')
const { createNotification } = require('../lib/notifications')

function parseCommunityId(param) {
  try {
    return BigInt(param)
  } catch {
    throw httpError('ID de comunidade inválido', 400)
  }
}

function serializeCommunityRow(c, extras = {}) {
  const id = c.id?.toString?.() ?? String(c.id)
  const memberCount = c._count?.members ?? extras.memberCount ?? 0
  return {
    id,
    name: c.name,
    description: c.description ?? null,
    avatarUrl: c.avatarUrl ?? null,
    isPublic: Boolean(c.isPublic),
    creatorId: c.creatorId,
    createdAt: c.createdAt,
    creator: c.creator
      ? {
          id: c.creator.id,
          username: c.creator.username,
          avatarUrl: c.creator.avatarUrl ?? null,
        }
      : null,
    ...extras,
    memberCount,
  }
}

const getMyCommunities = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const userId = req.user.id

  const memberships = await prisma.communityMember.findMany({
    where: { userId },
    include: {
      community: {
        include: {
          _count: { select: { members: true } },
          creator: { select: { id: true, username: true, avatarUrl: true } },
        },
      },
    },
    orderBy: { joinedAt: 'desc' },
  })

  const created = []
  const joined = []
  for (const m of memberships) {
    const row = serializeCommunityRow(m.community, {
      role: m.role,
    })
    if (m.community.creatorId === userId) {
      created.push(row)
    } else {
      joined.push(row)
    }
  }

  res.json(ApiResponse.success({ created, joined }))
})

const createCommunity = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const userId = req.user.id
  const b = req.body ?? {}
  const name = typeof b.name === 'string' ? b.name.trim() : ''
  const description =
    typeof b.description === 'string' && b.description.trim()
      ? b.description.trim().slice(0, 500)
      : null
  const isPublic = b.isPublic !== false && b.isPublic !== 'false'

  if (!name) {
    throw httpError('Nome obrigatório', 400)
  }

  const community = await prisma.community.create({
    data: {
      name: name.slice(0, 100),
      description,
      isPublic,
      creatorId: userId,
      members: {
        create: { userId, role: 'admin' },
      },
    },
    include: {
      _count: { select: { members: true } },
      creator: { select: { id: true, username: true, avatarUrl: true } },
    },
  })

  const payload = serializeCommunityRow(community, { role: 'admin' })
  res.status(201).json(ApiResponse.success({ community: payload }))
})

const joinCommunity = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const userId = req.user.id
  const communityId = parseCommunityId(req.params.id)

  const communityRow = await prisma.community.findUnique({
    where: { id: communityId },
    select: { id: true, isPublic: true, creatorId: true, name: true },
  })
  if (!communityRow) {
    throw httpError('Comunidade não encontrada', 404)
  }
  if (!communityRow.isPublic) {
    throw httpError('Esta comunidade é privada', 403)
  }

  const existing = await prisma.communityMember.findUnique({
    where: { communityId_userId: { communityId, userId } },
  })

  if (existing) {
    return res.json(ApiResponse.success({ alreadyMember: true }))
  }

  await prisma.communityMember.create({
    data: { communityId, userId, role: 'member' },
  })

  if (communityRow.creatorId) {
    void createNotification(prisma, {
      userId: communityRow.creatorId,
      actorId: userId,
      type: 'community_join',
      title: communityRow.name,
      message: `${req.user.username} entrou na tua comunidade`,
      communityId,
      referenceId: `community_join:${communityId.toString()}:u:${userId}`,
    }).catch(() => {})
  }

  res.json(ApiResponse.success({ joined: true }))
})

const leaveCommunity = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const userId = req.user.id
  const communityId = parseCommunityId(req.params.id)

  const community = await prisma.community.findUnique({
    where: { id: communityId },
    select: { creatorId: true },
  })
  if (!community) {
    throw httpError('Comunidade não encontrada', 404)
  }
  if (community.creatorId === userId) {
    throw httpError('O criador não pode sair da comunidade. Elimina-a em vez disso.', 400)
  }

  await prisma.communityMember.delete({
    where: { communityId_userId: { communityId, userId } },
  })

  res.json(ApiResponse.success({ left: true }))
})

const deleteCommunity = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const userId = req.user.id
  const communityId = parseCommunityId(req.params.id)

  const community = await prisma.community.findUnique({
    where: { id: communityId },
    select: { id: true, creatorId: true },
  })
  if (!community) {
    throw httpError('Comunidade não encontrada', 404)
  }
  if (community.creatorId !== userId) {
    throw httpError('Apenas o criador pode eliminar a comunidade', 403)
  }

  await prisma.community.delete({ where: { id: communityId } })
  res.json(ApiResponse.success({ deleted: true }))
})

const getPublicCommunities = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : ''
  const userId = req.user?.id

  const where = {
    isPublic: true,
    ...(search ? { name: { contains: search } } : {}),
  }

  const rows = await prisma.community.findMany({
    where,
    include: {
      _count: { select: { members: true } },
      creator: { select: { id: true, username: true, avatarUrl: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 40,
  })

  let memberCommunityIds = new Set()
  if (userId) {
    const mine = await prisma.communityMember.findMany({
      where: { userId, communityId: { in: rows.map((r) => r.id) } },
      select: { communityId: true },
    })
    memberCommunityIds = new Set(mine.map((m) => m.communityId.toString()))
  }

  const items = rows.map((c) =>
    serializeCommunityRow(c, {
      isMember: memberCommunityIds.has(c.id.toString()),
    }),
  )

  res.json(ApiResponse.success(items))
})

const getMembers = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const userId = req.user.id
  const communityId = parseCommunityId(req.params.id)

  const access = await prisma.communityMember.findUnique({
    where: { communityId_userId: { communityId, userId } },
  })
  if (!access) {
    throw httpError('Sem acesso a esta comunidade', 403)
  }

  const rows = await prisma.communityMember.findMany({
    where: { communityId },
    include: {
      user: { select: { id: true, username: true, avatarUrl: true } },
    },
    orderBy: { joinedAt: 'asc' },
    take: 200,
  })

  res.json(
    ApiResponse.success(
      rows.map((m) => ({
        id: m.id.toString(),
        userId: m.userId,
        role: m.role,
        joinedAt: m.joinedAt,
        user: m.user,
      })),
    ),
  )
})

module.exports = {
  getMyCommunities,
  createCommunity,
  joinCommunity,
  leaveCommunity,
  deleteCommunity,
  getPublicCommunities,
  getMembers,
}
