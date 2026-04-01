'use strict'

const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { httpError } = require('../utils/httpError')
const { serializeScene } = require('../utils/serializePrisma')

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

/** Read scenes if novel is published (anyone) or user is author. */
async function assertNovelReadable(prisma, novelId, user) {
  const novel = await prisma.visualNovel.findUnique({
    where: { id: novelId },
    select: { id: true, authorId: true, status: true },
  })
  if (!novel) {
    throw httpError('Visual novel not found', 404)
  }
  const isOwner = user && user.id === novel.authorId
  const isPublished = novel.status === 'published'
  if (!isOwner && !isPublished) {
    throw httpError('Visual novel not found', 404)
  }
  return novel
}

const listByNovel = asyncHandler(async (req, res) => {
  const novelId = parseBigIntId(req.params.novelId, 'novel id')
  const prisma = getPrisma()
  await assertNovelReadable(prisma, novelId, req.user)

  const rows = await prisma.scene.findMany({
    where: { vnId: novelId },
    orderBy: { orderNumber: 'asc' },
  })

  res.json(
    ApiResponse.success({
      scenes: rows.map(serializeScene),
    }),
  )
})

const getById = asyncHandler(async (req, res) => {
  const id = parseBigIntId(req.params.id, 'scene id')
  const prisma = getPrisma()

  const row = await prisma.scene.findUnique({
    where: { id },
    include: {
      vn: { select: { authorId: true, status: true } },
    },
  })
  if (!row) {
    throw httpError('Scene not found', 404)
  }
  const isOwner = req.user && req.user.id === row.vn.authorId
  const isPublished = row.vn.status === 'published'
  if (!isOwner && !isPublished) {
    throw httpError('Scene not found', 404)
  }

  const { vn: _vn, ...scene } = row
  res.json(ApiResponse.success({ scene: serializeScene(scene) }))
})

/** Same visibility as getById, includes minimal novel context. */
const getSceneFull = asyncHandler(async (req, res) => {
  const id = parseBigIntId(req.params.id, 'scene id')
  const prisma = getPrisma()

  const row = await prisma.scene.findUnique({
    where: { id },
    include: {
      vn: {
        select: {
          id: true,
          title: true,
          status: true,
          authorId: true,
        },
      },
    },
  })
  if (!row) {
    throw httpError('Scene not found', 404)
  }
  const isOwner = req.user && req.user.id === row.vn.authorId
  const isPublished = row.vn.status === 'published'
  if (!isOwner && !isPublished) {
    throw httpError('Scene not found', 404)
  }

  const { vn, ...sceneRow } = row
  const novelPayload = vn
    ? {
        id: vn.id.toString(),
        title: vn.title,
        status: vn.status,
        ...(isOwner ? { authorId: vn.authorId } : {}),
      }
    : null
  res.json(
    ApiResponse.success({
      scene: serializeScene(sceneRow),
      novel: novelPayload,
    }),
  )
})

const create = asyncHandler(async (req, res) => {
  const novelId = parseBigIntId(req.params.novelId, 'novel id')
  const prisma = getPrisma()
  await assertNovelOwned(prisma, novelId, req.user.id)

  const b = req.body ?? {}
  const sceneCodeRaw =
    typeof b.sceneCode === 'string' ? b.sceneCode.trim().slice(0, 50) : ''
  const sceneCode =
    sceneCodeRaw ||
    `sc_${novelId.toString()}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`

  let orderNumber =
    typeof b.orderNumber === 'number' && !Number.isNaN(b.orderNumber)
      ? Math.floor(b.orderNumber)
      : null
  if (orderNumber === null) {
    const agg = await prisma.scene.aggregate({
      where: { vnId: novelId },
      _max: { orderNumber: true },
    })
    orderNumber = (agg._max.orderNumber ?? -1) + 1
  }

  const description =
    b.description === null || b.description === undefined
      ? undefined
      : typeof b.description === 'string'
        ? b.description
        : undefined

  const typeRaw =
    b.type !== undefined && b.type !== null
      ? b.type
      : b.sceneType !== undefined && b.sceneType !== null
        ? b.sceneType
        : undefined
  const sceneType =
    typeRaw === undefined
      ? undefined
      : typeof typeRaw === 'string'
        ? typeRaw.slice(0, 20)
        : undefined

  const orientation =
    b.orientation === null || b.orientation === undefined
      ? undefined
      : typeof b.orientation === 'string'
        ? b.orientation.slice(0, 20)
        : undefined

  let width
  if (b.width != null && b.width !== '') {
    const n = Number(b.width)
    if (!Number.isNaN(n)) width = Math.floor(n)
  }
  let height
  if (b.height != null && b.height !== '') {
    const n = Number(b.height)
    if (!Number.isNaN(n)) height = Math.floor(n)
  }

  let backgroundAssetId = null
  if (b.backgroundAssetId != null && b.backgroundAssetId !== '') {
    backgroundAssetId = parseBigIntId(
      String(b.backgroundAssetId),
      'backgroundAssetId',
    )
  }
  let musicAssetId = null
  if (b.musicAssetId != null && b.musicAssetId !== '') {
    musicAssetId = parseBigIntId(String(b.musicAssetId), 'musicAssetId')
  }

  let row
  try {
    row = await prisma.scene.create({
      data: {
        vnId: novelId,
        sceneCode,
        title:
          b.title === null
            ? null
            : typeof b.title === 'string'
              ? b.title.slice(0, 150)
              : undefined,
        description: description ?? undefined,
        sceneType: sceneType ?? undefined,
        orientation: orientation ?? undefined,
        width: width ?? undefined,
        height: height ?? undefined,
        orderNumber,
        backgroundAssetId: backgroundAssetId ?? undefined,
        musicAssetId: musicAssetId ?? undefined,
        textContent:
          b.textContent === null
            ? null
            : typeof b.textContent === 'string'
              ? b.textContent
              : undefined,
      },
    })
  } catch (e) {
    if (e.code === 'P2002') {
      throw httpError('sceneCode already exists', 409)
    }
    throw e
  }

  res.status(201).json(ApiResponse.success({ scene: serializeScene(row) }))
})

const update = asyncHandler(async (req, res) => {
  const id = parseBigIntId(req.params.id, 'scene id')
  const prisma = getPrisma()

  const existing = await prisma.scene.findUnique({
    where: { id },
    include: { vn: { select: { authorId: true } } },
  })
  if (!existing || existing.vn.authorId !== req.user.id) {
    throw httpError('Scene not found', 404)
  }

  const b = req.body ?? {}
  const data = {}

  if (b.sceneCode !== undefined) {
    const c = String(b.sceneCode).trim().slice(0, 50)
    if (!c) throw httpError('sceneCode cannot be empty', 400)
    data.sceneCode = c
  }
  if (b.title !== undefined) {
    data.title =
      b.title === null ? null : String(b.title).slice(0, 150)
  }
  if (b.description !== undefined) {
    data.description =
      b.description === null ? null : String(b.description)
  }
  if (b.type !== undefined || b.sceneType !== undefined) {
    const t = b.type !== undefined ? b.type : b.sceneType
    data.sceneType = t === null ? null : String(t).slice(0, 20)
  }
  if (b.orientation !== undefined) {
    data.orientation =
      b.orientation === null ? null : String(b.orientation).slice(0, 20)
  }
  if (b.width !== undefined) {
    if (b.width === null) data.width = null
    else {
      const n = Number(b.width)
      if (!Number.isNaN(n)) data.width = Math.floor(n)
    }
  }
  if (b.height !== undefined) {
    if (b.height === null) data.height = null
    else {
      const n = Number(b.height)
      if (!Number.isNaN(n)) data.height = Math.floor(n)
    }
  }
  if (b.orderNumber !== undefined) {
    const n = Number(b.orderNumber)
    if (Number.isNaN(n)) throw httpError('Invalid orderNumber', 400)
    data.orderNumber = Math.floor(n)
  }
  if (b.textContent !== undefined) {
    data.textContent = b.textContent === null ? null : String(b.textContent)
  }
  if (b.backgroundAssetId !== undefined) {
    if (b.backgroundAssetId === null || b.backgroundAssetId === '') {
      data.backgroundAssetId = null
    } else {
      data.backgroundAssetId = parseBigIntId(
        String(b.backgroundAssetId),
        'backgroundAssetId',
      )
    }
  }
  if (b.musicAssetId !== undefined) {
    if (b.musicAssetId === null || b.musicAssetId === '') {
      data.musicAssetId = null
    } else {
      data.musicAssetId = parseBigIntId(
        String(b.musicAssetId),
        'musicAssetId',
      )
    }
  }

  if (Object.keys(data).length === 0) {
    const { vn: _vn, ...scene } = existing
    return res.json(ApiResponse.success({ scene: serializeScene(scene) }))
  }

  let row
  try {
    row = await prisma.scene.update({
      where: { id },
      data,
    })
  } catch (e) {
    if (e.code === 'P2002') {
      throw httpError('sceneCode already exists', 409)
    }
    throw e
  }

  res.json(ApiResponse.success({ scene: serializeScene(row) }))
})

const remove = asyncHandler(async (req, res) => {
  const id = parseBigIntId(req.params.id, 'scene id')
  const prisma = getPrisma()

  const existing = await prisma.scene.findUnique({
    where: { id },
    include: { vn: { select: { authorId: true } } },
  })
  if (!existing || existing.vn.authorId !== req.user.id) {
    throw httpError('Scene not found', 404)
  }

  await prisma.scene.delete({ where: { id } })
  res.json(ApiResponse.success({ deleted: true, id: id.toString() }))
})

module.exports = {
  listByNovel,
  getScenes: listByNovel,
  getById,
  getScene: getById,
  getSceneFull,
  create,
  createScene: create,
  update,
  updateScene: update,
  remove,
  deleteScene: remove,
}
