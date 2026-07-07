'use strict'

const { getPrisma } = require('../lib/prisma')
const { ApiResponse } = require('../utils/ApiResponse')

/**
 * Parse route param as BigInt (novels, scenes, assets, comments).
 * @param {string} raw
 */
function parseBigIntParam(raw) {
  try {
    return BigInt(raw)
  } catch {
    return null
  }
}

/**
 * Parse route param as integer user id.
 * @param {string} raw
 */
function parseIntParam(raw) {
  const n = parseInt(String(raw), 10)
  return Number.isNaN(n) ? null : n
}

/**
 * Factory: verify authenticated user owns the resource (direct owner field).
 *
 * @param {string} model Prisma delegate name (visualNovel, vnAsset, novelComment, …)
 * @param {string} [idParam='id']
 * @param {string} [ownerField='authorId']
 * @param {{ idKind?: 'bigint' | 'int' }} [opts]
 */
function assertOwnership(
  model,
  idParam = 'id',
  ownerField = 'authorId',
  opts = {},
) {
  const idKind = opts.idKind ?? 'bigint'

  return async (req, res, next) => {
    const prisma = getPrisma()
    const rawId = req.params[idParam]
    const userId = req.user?.id

    const resourceId =
      idKind === 'int' ? parseIntParam(rawId) : parseBigIntParam(rawId)

    if (resourceId == null || !userId) {
      return res
        .status(400)
        .json(ApiResponse.error('Bad request', 400))
    }

    const record = await prisma[model].findFirst({
      where: { id: resourceId, [ownerField]: userId },
      select: { id: true },
    })

    if (!record) {
      return res
        .status(404)
        .json(ApiResponse.error('Not found', 404))
    }

    req.resourceId = resourceId
    next()
  }
}

/**
 * Verify the novel in :id or :novelId belongs to the authenticated user.
 * Sets req.resourceId (novel BigInt) and req.novelId.
 * @param {string} [paramName='id']
 */
function assertNovelOwnership(paramName = 'id') {
  return async (req, res, next) => {
    const prisma = getPrisma()
    const novelId = parseBigIntParam(req.params[paramName])
    const userId = req.user?.id

    if (novelId == null || !userId) {
      return res
        .status(400)
        .json(ApiResponse.error('Bad request', 400))
    }

    const record = await prisma.visualNovel.findFirst({
      where: { id: novelId, authorId: userId },
      select: { id: true },
    })

    if (!record) {
      return res
        .status(404)
        .json(ApiResponse.error('Not found', 404))
    }

    req.resourceId = novelId
    req.novelId = novelId
    next()
  }
}

/**
 * Scene must belong to a novel owned by the authenticated user.
 * Reads scene id from :id (default) or custom param.
 * @param {string} [sceneIdParam='id']
 */
function assertSceneOwnership(sceneIdParam = 'id') {
  return async (req, res, next) => {
    const prisma = getPrisma()
    const sceneId = parseBigIntParam(req.params[sceneIdParam])
    const userId = req.user?.id

    if (sceneId == null || !userId) {
      return res
        .status(400)
        .json(ApiResponse.error('Bad request', 400))
    }

    const scene = await prisma.scene.findFirst({
      where: {
        id: sceneId,
        vn: { authorId: userId },
      },
      select: { id: true, vnId: true },
    })

    if (!scene) {
      return res
        .status(404)
        .json(ApiResponse.error('Not found', 404))
    }

    req.resourceId = sceneId
    req.sceneId = sceneId
    if (scene.vnId != null) req.novelId = scene.vnId
    next()
  }
}

/**
 * Asset owned by uploader OR linked novel author.
 */
function assertAssetOwnership(idParam = 'id') {
  return async (req, res, next) => {
    const prisma = getPrisma()
    const assetId = parseBigIntParam(req.params[idParam])
    const userId = req.user?.id

    if (assetId == null || !userId) {
      return res
        .status(400)
        .json(ApiResponse.error('Bad request', 400))
    }

    const row = await prisma.vnAsset.findFirst({
      where: { id: assetId },
      select: {
        id: true,
        uploadedBy: true,
        vn: { select: { authorId: true } },
      },
    })

    if (!row) {
      return res
        .status(404)
        .json(ApiResponse.error('Not found', 404))
    }

    const isUploader = row.uploadedBy === userId
    const isNovelAuthor = row.vn?.authorId === userId
    if (!isUploader && !isNovelAuthor) {
      return res
        .status(404)
        .json(ApiResponse.error('Not found', 404))
    }

    req.resourceId = assetId
    next()
  }
}

module.exports = {
  assertOwnership,
  assertNovelOwnership,
  assertSceneOwnership,
  assertAssetOwnership,
  parseBigIntParam,
}
