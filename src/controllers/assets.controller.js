'use strict'

const crypto = require('node:crypto')
const sharp = require('sharp')
const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { uploadAsset: uploadAssetMulter } = require('../middlewares/uploadAssetMulter')
const blobService = require('../services/blob.service')
const { LIMITS } = require('../lib/businessRules')
const FileType = require('file-type')

function httpError(message, statusCode) {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

function serializeAsset(row) {
  if (!row) return null
  return {
    id: row.id.toString(),
    vnId: row.vnId != null ? row.vnId.toString() : null,
    assetType: row.assetType,
    originalUrl: row.originalUrl,
    watermarkedUrl: row.watermarkedUrl,
    thumbnailUrl: row.thumbnailUrl,
    assetHash: row.assetHash,
    fileSize: row.fileSize != null ? row.fileSize.toString() : null,
    width: row.width,
    height: row.height,
    uploadedBy: row.uploadedBy,
    isWatermarkedForOffline: row.isWatermarkedForOffline,
    createdAt: row.createdAt,
  }
}

/**
 * Process buffer: max 2048 on longest side; returns buffer + meta + extension key ('png' | 'jpg')
 */
async function buildOriginalAndMeta(inputBuffer) {
  const meta = await sharp(inputBuffer, { failOn: 'none' }).metadata()
  if (!meta.width || !meta.height) {
    throw httpError('Could not read image dimensions', 400)
  }

  const usePng = meta.format === 'png'
  const pipeline = sharp(inputBuffer)
    .rotate()
    .resize(2048, 2048, {
      fit: 'inside',
      withoutEnlargement: true,
    })

  const originalBuffer = usePng
    ? await pipeline.png({ compressionLevel: 8 }).toBuffer()
    : await pipeline.jpeg({ quality: 90, mozjpeg: true }).toBuffer()

  const outMeta = await sharp(originalBuffer).metadata()
  const ext = usePng ? 'png' : 'jpg'

  return {
    originalBuffer,
    width: outMeta.width ?? meta.width,
    height: outMeta.height ?? meta.height,
    ext,
  }
}

async function buildThumbnail(originalBuffer) {
  return sharp(originalBuffer)
    .resize(400, 400, {
      fit: 'inside',
      withoutEnlargement: true,
    })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer()
}

function parseOptionalBigInt(value) {
  if (value == null || value === '') return null
  try {
    return BigInt(value)
  } catch {
    throw httpError('Invalid vnId', 400)
  }
}


const uploadAsset = [
  uploadAssetMulter,
  asyncHandler(async (req, res) => {
    if (!req.file?.buffer) {
      throw httpError('File is required (field name: file)', 400)
    }

    if (req.file.size > LIMITS.MAX_ASSET_SIZE_BYTES) {
      throw httpError('Ficheiro demasiado grande (máx 20MB).', 413)
    }

    if (!LIMITS.ALLOWED_IMAGE_TYPES.includes(req.file.mimetype)) {
      throw httpError('Tipo de ficheiro não permitido.', 415)
    }

    const detected = await FileType.fromBuffer(req.file.buffer)
    if (!detected || !LIMITS.ALLOWED_IMAGE_TYPES.includes(detected.mime)) {
      throw httpError('Conteúdo do ficheiro inválido.', 415)
    }

    const assetHash = sha256(req.file.buffer)
    const prisma = getPrisma()

    const existing = await prisma.vnAsset.findUnique({
      where: { assetHash },
    })
    if (existing) {
      return res.status(200).json(
        ApiResponse.success({
          asset: serializeAsset(existing),
          duplicate: true,
        }),
      )
    }

    const { originalBuffer, width, height, ext } = await buildOriginalAndMeta(
      req.file.buffer,
    )
    const thumbBuffer = await buildThumbnail(originalBuffer)
    const userId = req.user?.id
    if (userId == null) {
      throw httpError('Authorization required', 401)
    }

    const originalMimeType = ext === 'png' ? 'image/png' : 'image/jpeg'

    let originalUpload
    let thumbUpload
    try {
      originalUpload = await blobService.uploadBuffer(originalBuffer, {
        originalName: `asset.${ext}`,
        mimeType: originalMimeType,
        folder: 'originals',
        userId: userId.toString(),
      })

      thumbUpload = await blobService.uploadBuffer(thumbBuffer, {
        originalName: 'thumbnail.jpg',
        mimeType: 'image/jpeg',
        folder: 'thumbnails',
        userId: userId.toString(),
      })
    } catch (uploadErr) {
      console.error('[assets] blob upload failed:', uploadErr.message)
      throw httpError('Falha ao guardar imagem no storage', 502)
    }

    const originalUrl = originalUpload.url
    const thumbnailUrl = thumbUpload.url

    const vnId = parseOptionalBigInt(req.body?.vnId)
    if (vnId != null) {
      const owned = await prisma.visualNovel.findFirst({
        where: { id: vnId, authorId: userId },
        select: { id: true },
      })
      if (!owned) {
        throw httpError('Visual novel not found', 404)
      }
    }

    const assetType =
      typeof req.body?.assetType === 'string' && req.body.assetType.trim()
        ? req.body.assetType.trim().slice(0, 30)
        : 'image'
    const uploadedBy = userId

    let created
    try {
      created = await prisma.vnAsset.create({
        data: {
          vnId,
          assetType,
          originalUrl,
          thumbnailUrl,
          assetHash,
          fileSize: BigInt(originalUpload.size),
          width,
          height,
          uploadedBy,
          isWatermarkedForOffline: false,
        },
      })
    } catch (e) {
      if (e.code === 'P2002') {
        const row = await prisma.vnAsset.findUnique({
          where: { assetHash },
        })
        if (row) {
          return res.status(200).json(
            ApiResponse.success({
              asset: serializeAsset(row),
              duplicate: true,
            }),
          )
        }
      }
      if (e.code === 'P2025') {
        console.error(
          '[assets] vnAsset.create returned P2025 — check for INSTEAD OF INSERT triggers on vn_assets',
        )
      }
      throw e
    }

    res.status(201).json(
      ApiResponse.success({
        asset: serializeAsset(created),
        duplicate: false,
      }),
    )
  }),
]

const getAssets = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const userId = req.user.id
  const vnIdRaw = req.query?.vnId

  let rows
  if (vnIdRaw != null && String(vnIdRaw).trim() !== '') {
    const vnId = parseOptionalBigInt(vnIdRaw)
    const novel = await prisma.visualNovel.findFirst({
      where: { id: vnId, authorId: userId },
      select: { id: true },
    })
    if (!novel) {
      throw httpError('Visual novel not found', 404)
    }
    rows = await prisma.vnAsset.findMany({
      where: { vnId },
      orderBy: { createdAt: 'desc' },
      take: 500,
    })
  } else {
    rows = await prisma.vnAsset.findMany({
      where: { uploadedBy: userId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    })
  }

  res.json(ApiResponse.success({ assets: rows.map(serializeAsset) }))
})

const deleteAsset = asyncHandler(async (req, res) => {
  const id = req.resourceId ?? (() => {
    try {
      return BigInt(req.params.id)
    } catch {
      throw httpError('Invalid asset id', 400)
    }
  })()

  const prisma = getPrisma()
  await prisma.vnAsset.delete({ where: { id } })
  res.json(ApiResponse.success({ deleted: true, id: id.toString() }))
})

module.exports = {
  uploadAsset,
  getAssets,
  deleteAsset,
}
