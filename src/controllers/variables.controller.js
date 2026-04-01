'use strict'

const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { httpError } = require('../utils/httpError')
const { serializeVariable } = require('../utils/serializePrisma')

const ALLOWED_TYPES = new Set(['integer', 'boolean', 'string'])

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

async function assertVariableOwned(prisma, variableId, userId) {
  const row = await prisma.variable.findUnique({
    where: { id: variableId },
    include: {
      vn: { select: { authorId: true } },
    },
  })
  if (!row || !row.vn || row.vn.authorId !== userId) {
    throw httpError('Variable not found', 404)
  }
  return row
}

const listByNovel = asyncHandler(async (req, res) => {
  const novelId = parseBigIntId(req.params.novelId, 'novel id')
  const prisma = getPrisma()
  await assertNovelOwned(prisma, novelId, req.user.id)

  const rows = await prisma.variable.findMany({
    where: { vnId: novelId },
    orderBy: { name: 'asc' },
  })

  res.json(
    ApiResponse.success({
      variables: rows.map(serializeVariable),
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

  const typeRaw =
    typeof b.type === 'string' ? b.type.trim().toLowerCase().slice(0, 20) : ''
  if (!ALLOWED_TYPES.has(typeRaw)) {
    throw httpError('type must be integer, boolean, or string', 400)
  }

  const defaultValue =
    b.defaultValue === null || b.defaultValue === undefined
      ? undefined
      : String(b.defaultValue).slice(0, 100)

  const description =
    b.description === null || b.description === undefined
      ? undefined
      : typeof b.description === 'string'
        ? b.description
        : undefined

  const row = await prisma.variable.create({
    data: {
      vnId: novelId,
      name,
      type: typeRaw,
      defaultValue,
      description,
    },
  })

  res.status(201).json(ApiResponse.success({ variable: serializeVariable(row) }))
})

const update = asyncHandler(async (req, res) => {
  const id = parseBigIntId(req.params.id, 'variable id')
  const prisma = getPrisma()
  await assertVariableOwned(prisma, id, req.user.id)

  const b = req.body ?? {}
  const data = {}

  if (b.name !== undefined) {
    const name =
      typeof b.name === 'string' ? b.name.trim().slice(0, 100) : ''
    if (!name) throw httpError('name cannot be empty', 400)
    data.name = name
  }
  if (b.type !== undefined) {
    const typeRaw =
      typeof b.type === 'string'
        ? b.type.trim().toLowerCase().slice(0, 20)
        : ''
    if (!ALLOWED_TYPES.has(typeRaw)) {
      throw httpError('type must be integer, boolean, or string', 400)
    }
    data.type = typeRaw
  }
  if (b.defaultValue !== undefined) {
    data.defaultValue =
      b.defaultValue === null || b.defaultValue === ''
        ? null
        : String(b.defaultValue).slice(0, 100)
  }
  if (b.description !== undefined) {
    data.description =
      b.description === null ? null : String(b.description)
  }

  if (Object.keys(data).length === 0) {
    const row = await prisma.variable.findUnique({ where: { id } })
    return res.json(ApiResponse.success({ variable: serializeVariable(row) }))
  }

  const row = await prisma.variable.update({
    where: { id },
    data,
  })

  res.json(ApiResponse.success({ variable: serializeVariable(row) }))
})

const remove = asyncHandler(async (req, res) => {
  const id = parseBigIntId(req.params.id, 'variable id')
  const prisma = getPrisma()
  await assertVariableOwned(prisma, id, req.user.id)

  await prisma.variable.delete({ where: { id } })
  res.json(ApiResponse.success({ deleted: true, id: id.toString() }))
})

module.exports = {
  listByNovel,
  create,
  update,
  remove,
}
