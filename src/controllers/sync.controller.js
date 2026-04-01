'use strict'

const crypto = require('node:crypto')

const asyncHandler = require('../utils/asyncHandler').asyncHandler
const ApiResponse = require('../utils/ApiResponse').ApiResponse
const { getPrisma } = require('../lib/prisma')
const blobService = require('../services/blob.service')
const { httpError } = require('../utils/httpError')
const { assertUniqueTitleForAuthor } = require('../utils/novelTitleUnique')

function parseBigIntId(value, label) {
  try {
    if (value == null) throw new Error('missing')
    const s = String(value).trim()
    return BigInt(s)
  } catch {
    throw httpError(`Invalid ${label}`, 400)
  }
}

function getSlideTextContent(slide) {
  const chunk =
    slide?.textData ??
    slide?.illustrationData ??
    slide?.coverData ??
    slide?.mangaData ??
    slide?.vnData ??
    null

  // Keep backward compatibility with the existing frontend parser:
  // store the raw slide payload chunk as JSON.
  return JSON.stringify(chunk ?? {})
}

async function assertNovelOwned(prisma, novelId, userId) {
  const novel = await prisma.visualNovel.findFirst({
    where: { id: novelId, authorId: userId },
    select: { id: true },
  })
  if (!novel) throw httpError('Visual novel not found', 404)
}

async function assertSceneOwned(prisma, sceneId, userId) {
  const scene = await prisma.scene.findFirst({
    where: { id: sceneId },
    include: { vn: { select: { authorId: true } } },
  })
  if (!scene || scene.vn?.authorId !== userId) {
    throw httpError('Scene not found', 404)
  }
  return scene
}

// POST /api/sync/project
// Receives the full project JSON from Desktop, syncs to DB.
const syncProject = asyncHandler(async (req, res) => {
  try {
    console.log('[SyncController] Received sync request')
    console.log('[SyncController] User:', req.user?.id, req.user?.username)

    const prisma = getPrisma()
    const { project } = req.body ?? {}
    const userId = req.user?.id

    console.log('[SyncController] Project:', {
      title: project?.title,
      slideCount: project?.slides?.length,
      novelId: project?.novelId,
    })

    if (!project || typeof project !== 'object' || !project.title) {
      return res.status(400).json(ApiResponse.error('Invalid project data'))
    }
    if (!userId || typeof userId !== 'number') {
      return res.status(401).json(ApiResponse.error('Authorization required'))
    }

    const title =
      typeof project.title === 'string' && project.title.trim()
        ? project.title.trim().slice(0, 200)
        : 'Untitled'

    const description =
      typeof project.description === 'string' ? project.description : ''

    const pNovelId =
      typeof project.novelId === 'string' && project.novelId.trim()
        ? project.novelId.trim()
        : null

    const orientationFromSlides =
      project.slides?.[0]?.orientation != null
        ? String(project.slides[0].orientation).slice(0, 20)
        : null

    let novel
    if (pNovelId && /^\d+$/.test(pNovelId)) {
      const novelId = BigInt(pNovelId)
      await assertNovelOwned(prisma, novelId, userId)
      await assertUniqueTitleForAuthor(prisma, userId, title, novelId)
      novel = await prisma.visualNovel.update({
        where: { id: novelId },
        data: {
          title,
          description,
          updatedAt: new Date(),
          orientation: orientationFromSlides ?? undefined,
        },
      })
    } else {
      const existingByTitle = await prisma.visualNovel.findFirst({
        where: { authorId: userId, title },
        select: { id: true },
      })
      if (existingByTitle) {
        novel = await prisma.visualNovel.update({
          where: { id: existingByTitle.id },
          data: {
            title,
            description,
            updatedAt: new Date(),
            orientation: orientationFromSlides ?? undefined,
          },
        })
      } else {
        novel = await prisma.visualNovel.create({
          data: {
            title,
            description,
            authorId: userId,
            status: 'draft',
            orientation: orientationFromSlides ?? 'vertical',
          },
        })
      }
    }

    const novelId = novel.id
    console.log('[SyncController] Novel upserted:', novel.id.toString())

    const syncedSlides = []

    const slides = Array.isArray(project.slides) ? project.slides : []
    console.log('[SyncController] Syncing', slides.length, 'slides...')
    for (let index = 0; index < slides.length; index++) {
      const slide = slides[index]
      if (!slide || typeof slide !== 'object') continue

      const localId = slide.id
      const sceneOrder =
        typeof slide.order === 'number' && !Number.isNaN(slide.order)
          ? Math.floor(slide.order)
          : index
      const sceneWidth =
        typeof slide.width === 'number' && !Number.isNaN(slide.width)
          ? Math.floor(slide.width)
          : undefined
      const sceneHeight =
        typeof slide.height === 'number' && !Number.isNaN(slide.height)
          ? Math.floor(slide.height)
          : undefined

      const sceneType =
        typeof slide.type === 'string' && slide.type.trim()
          ? slide.type.trim().slice(0, 20)
          : 'vn'

      const orientation =
        typeof slide.orientation === 'string' && slide.orientation.trim()
          ? slide.orientation.trim().slice(0, 20)
          : null

      const textContent = getSlideTextContent(slide)

      const slideBackendId =
        typeof slide.backendId === 'string' && slide.backendId.trim()
          ? slide.backendId.trim()
          : null

      let scene
      if (slideBackendId && /^\d+$/.test(slideBackendId)) {
        const sceneId = BigInt(slideBackendId)
        await assertSceneOwned(prisma, sceneId, userId)

        scene = await prisma.scene.update({
          where: { id: sceneId },
          data: {
            vnId: novelId,
            title:
              typeof slide.name === 'string' && slide.name.trim()
                ? slide.name.trim().slice(0, 150)
                : null,
            orderNumber: sceneOrder,
            sceneType,
            orientation: orientation ?? undefined,
            width: sceneWidth ?? undefined,
            height: sceneHeight ?? undefined,
            textContent,
          },
        })
      } else {
        const sceneCodeBase = `slide_${localId ?? crypto.randomUUID()}`
        const sceneCode = sceneCodeBase.slice(0, 50)

        scene = await prisma.scene.create({
          data: {
            vnId: novelId,
            sceneCode,
            title:
              typeof slide.name === 'string' && slide.name.trim()
                ? slide.name.trim().slice(0, 150)
                : null,
            orderNumber: sceneOrder,
            sceneType,
            orientation: orientation ?? undefined,
            width: sceneWidth ?? undefined,
            height: sceneHeight ?? undefined,
            textContent,
          },
        })
      }

      syncedSlides.push({
        localId: String(localId),
        backendId: scene.id.toString(),
      })
    }

    console.log('[SyncController] All slides synced:', syncedSlides)

    return res.json(
      ApiResponse.success({
        novelId: novelId.toString(),
        syncedSlides,
        syncedAt: new Date().toISOString(),
      }),
    )
  } catch (err) {
    console.error('[SyncController] Error:', err?.message)
    console.error('[SyncController] Stack:', err?.stack)
    console.error('Sync error details:', err)
    const status =
      err && typeof err === 'object' && typeof err.statusCode === 'number'
        ? err.statusCode
        : 500
    const msg =
      err && typeof err === 'object' && 'message' in err
        ? String(err.message)
        : 'Unknown error'
    return res.status(status).json(
      ApiResponse.error(status === 500 ? `Sync failed: ${msg}` : msg),
    )
  }
})

// POST /api/sync/thumbnail/:slideId
// Receives a thumbnail image, uploads to Azure, then stores its URL in scene.textContent.
const uploadSlideThumbnail = asyncHandler(async (req, res) => {
  const prisma = getPrisma()
  const file = req.file
  const userId = req.user?.id
  const slideId = req.params?.slideId

  if (!file?.buffer) {
    return res.status(400).json(ApiResponse.error('No thumbnail provided'))
  }
  if (!slideId || !/^\d+$/.test(String(slideId))) {
    return res.status(400).json(ApiResponse.error('Invalid slideId'))
  }
  if (!userId || typeof userId !== 'number') {
    return res.status(401).json(ApiResponse.error('Authorization required'))
  }

  console.log('[SyncController] Uploading thumbnail for slide:', slideId)
  console.log('[SyncController] File size:', file.size, 'bytes')

  const sceneId = BigInt(slideId)
  await assertSceneOwned(prisma, sceneId, userId)

  try {
    const upload = await blobService.uploadBuffer(file.buffer, {
      originalName: `thumbnail-${slideId}.jpg`,
      mimeType: file.mimetype || 'image/jpeg',
      folder: 'thumbnails',
      userId: userId.toString(),
    })

    console.log('[SyncController] Thumbnail uploaded:', upload.url)

    const scene = await prisma.scene.findUnique({
      where: { id: sceneId },
      select: { textContent: true },
    })

    const raw = scene?.textContent
    let payload = {}
    if (raw && typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          payload = parsed
        }
      } catch {
        // Ignore parse errors: we'll overwrite with a new minimal payload.
      }
    }

    payload.thumbnailUrl = upload.url

    await prisma.scene.update({
      where: { id: sceneId },
      data: { textContent: JSON.stringify(payload) },
    })

    return res.json(
      ApiResponse.success({
        thumbnailUrl: upload.url,
        blobName: upload.blobName,
        slideId: slideId.toString(),
      }),
    )
  } catch (err) {
    console.error('[SyncController] Thumbnail upload error:', err)
    const msg =
      err && typeof err === 'object' && 'message' in err
        ? String(err.message)
        : String(err)
    return res.status(500).json(ApiResponse.error(`Thumbnail upload failed: ${msg}`))
  }
})

module.exports = {
  syncProject,
  uploadSlideThumbnail,
}

