'use strict'

const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { httpError } = require('../utils/httpError')
const { serializeCharacter } = require('../utils/serializePrisma')

function parseBigIntId(param, label = 'id') {
  try {
    return BigInt(param)
  } catch {
    throw httpError(`Invalid ${label}`, 400)
  }
}

async function assertNovelOwned(prisma, novelId, userId) {
  const novel = await prisma.visualNovel.findFirst({
    where: { id: novelId, authorId: userId },
    select: { id: true },
  })
  if (!novel) {
    throw httpError('Visual novel not found', 404)
  }
  return novel
}

async function assertCharacterOwned(prisma, characterId, userId) {
  const row = await prisma.character.findUnique({
    where: { id: characterId },
    include: {
      vn: { select: { authorId: true } },
    },
  })
  if (!row || !row.vn || row.vn.authorId !== userId) {
    throw httpError('Character not found', 404)
  }
  return row
}

const listByNovel = asyncHandler(async (req, res) => {
  const novelId = parseBigIntId(req.params.novelId, 'novel id')
  const prisma = getPrisma()
  await assertNovelOwned(prisma, novelId, req.user.id)

  const rows = await prisma.character.findMany({
    where: { vnId: novelId },
    orderBy: { createdAt: 'asc' },
  })

  res.json(
    ApiResponse.success({
      characters: rows.map(serializeCharacter),
    }),
  )
})

const create = asyncHandler(async (req, res) => {
  const novelId = parseBigIntId(req.params.novelId, 'novel id')
  const prisma = getPrisma()
  await assertNovelOwned(prisma, novelId, req.user.id)

  const b = req.body ?? {}
  const name =
    typeof b.name === 'string' ? b.name.trim().slice(0, 100) : ''
  if (!name) {
    throw httpError('name is required', 400)
  }

  const description =
    b.description === null || b.description === undefined
      ? undefined
      : typeof b.description === 'string'
        ? b.description
        : undefined

  let color
  if (b.color !== undefined && b.color !== null) {
    const c = String(b.color).trim().slice(0, 7)
    if (c && !/^#[0-9A-Fa-f]{3}([0-9A-Fa-f]{3})?$/.test(c)) {
      throw httpError('color must be a hex like #RRGGBB', 400)
    }
    color = c || null
  }

  let defaultSpriteId
  if (b.defaultSpriteId != null && b.defaultSpriteId !== '') {
    defaultSpriteId = parseBigIntId(String(b.defaultSpriteId), 'defaultSpriteId')
  }

  const row = await prisma.character.create({
    data: {
      vnId: novelId,
      name,
      description,
      color: color ?? undefined,
      defaultSpriteId: defaultSpriteId ?? undefined,
    },
  })

  res.status(201).json(ApiResponse.success({ character: serializeCharacter(row) }))
})

const update = asyncHandler(async (req, res) => {
  const id = parseBigIntId(req.params.id, 'character id')
  const prisma = getPrisma()
  await assertCharacterOwned(prisma, id, req.user.id)

  const b = req.body ?? {}
  const data = {}

  if (b.name !== undefined) {
    const name =
      typeof b.name === 'string' ? b.name.trim().slice(0, 100) : ''
    if (!name) throw httpError('name cannot be empty', 400)
    data.name = name
  }
  if (b.description !== undefined) {
    data.description =
      b.description === null ? null : String(b.description)
  }
  if (b.color !== undefined) {
    if (b.color === null || b.color === '') {
      data.color = null
    } else {
      const c = String(b.color).trim().slice(0, 7)
      if (!/^#[0-9A-Fa-f]{3}([0-9A-Fa-f]{3})?$/.test(c)) {
        throw httpError('color must be a hex like #RRGGBB', 400)
      }
      data.color = c
    }
  }
  if (b.defaultSpriteId !== undefined) {
    if (b.defaultSpriteId === null || b.defaultSpriteId === '') {
      data.defaultSpriteId = null
    } else {
      data.defaultSpriteId = parseBigIntId(
        String(b.defaultSpriteId),
        'defaultSpriteId',
      )
    }
  }

  if (Object.keys(data).length === 0) {
    const row = await prisma.character.findUnique({ where: { id } })
    return res.json(ApiResponse.success({ character: serializeCharacter(row) }))
  }

  const row = await prisma.character.update({
    where: { id },
    data,
  })

  res.json(ApiResponse.success({ character: serializeCharacter(row) }))
})

const remove = asyncHandler(async (req, res) => {
  const id = parseBigIntId(req.params.id, 'character id')
  const prisma = getPrisma()
  await assertCharacterOwned(prisma, id, req.user.id)

  await prisma.character.delete({ where: { id } })
  res.json(ApiResponse.success({ deleted: true, id: id.toString() }))
})

module.exports = {
  listByNovel,
  create,
  update,
  remove,
}
